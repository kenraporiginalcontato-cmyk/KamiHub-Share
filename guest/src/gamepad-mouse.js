// KamiHub v1.7.0 — Simulador de Mouse pelo Controle Físico (Modo Desktop Deitado na Cama).
// Permite controlar o ponteiro, rolagem e cliques do PC remoto diretamente pelo gamepad.
// Segure Select (Back) + L1 (LB) por 350 ms para alternar entre Controle de Jogo e Mouse.
// Zero dependências de DOM: 100% testável em Node --test e no navegador.

import { GAMEPAD_BUTTONS } from './pad-mapping.js?v=192';

export const GAMEPAD_MOUSE_DEFAULTS = Object.freeze({
  speed: 18,
  precisionFactor: 0.35,
  scrollSpeed: 28,
  deadzone: 0.16,
  holdToggleMs: 350,
});

const TOGGLE_COMBO_MASK = GAMEPAD_BUTTONS.BACK | GAMEPAD_BUTTONS.LEFT_SHOULDER; // 0x0020 | 0x0100
const PRECISION_LT_THRESHOLD = 110;
const NOMINAL_FRAME_MS = 1000 / 60;

function clamp(n, min, max, fallback) {
  const v = Number(n);
  if (!Number.isFinite(v)) return fallback;
  return Math.max(min, Math.min(max, v));
}

function normalizeConfig(raw, base = GAMEPAD_MOUSE_DEFAULTS) {
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    speed: clamp(src.speed, 2, 60, base.speed),
    precisionFactor: clamp(src.precisionFactor, 0.1, 1, base.precisionFactor),
    scrollSpeed: clamp(src.scrollSpeed, 4, 120, base.scrollSpeed),
    deadzone: clamp(src.deadzone, 0.04, 0.5, base.deadzone),
    holdToggleMs: clamp(src.holdToggleMs, 100, 2000, base.holdToggleMs),
  };
}

function normAxis(raw) {
  const n = Number(raw);
  if (!Number.isFinite(n)) return 0;
  if (Math.abs(n) <= 1 && !Number.isInteger(n)) {
    return Math.max(-1, Math.min(1, n));
  }
  const scaled = n < 0 ? n / 32768 : n / 32767;
  return Math.max(-1, Math.min(1, scaled));
}

function readState(state) {
  const s = state && typeof state === 'object' ? state : {};
  const rawButtons = Number(s.buttons);
  return {
    buttons: Number.isFinite(rawButtons) ? ((Math.trunc(rawButtons) & 0xffff) >>> 0) : 0,
    lx: Number.isFinite(Number(s.lx)) ? Number(s.lx) : 0,
    ly: Number.isFinite(Number(s.ly)) ? Number(s.ly) : 0,
    rx: Number.isFinite(Number(s.rx)) ? Number(s.rx) : 0,
    ry: Number.isFinite(Number(s.ry)) ? Number(s.ry) : 0,
    lt: Number.isFinite(Number(s.lt)) ? Math.max(0, Math.min(255, Number(s.lt))) : 0,
    rt: Number.isFinite(Number(s.rt)) ? Math.max(0, Math.min(255, Number(s.rt))) : 0,
  };
}

function nowMsFallback() {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

export function createGamepadMouseSimulator({
  onMoveRel = null,
  onButton = null,
  onWheel = null,
  onShortcut = null,
  onToggle = null,
  config = null,
} = {}) {
  let cfg = normalizeConfig(config, GAMEPAD_MOUSE_DEFAULTS);
  let enabled = false;
  let comboHoldStartMs = null;
  let comboLatched = false;
  let prevButtons = 0;
  let lastProcessMs = null;

  let heldLeft = false;
  let heldRight = false;

  let remDx = 0;
  let remDy = 0;
  let remWx = 0;
  let remWy = 0;

  function releaseHeldButtons() {
    if (heldLeft) {
      heldLeft = false;
      if (typeof onButton === 'function') onButton('left', false);
    }
    if (heldRight) {
      heldRight = false;
      if (typeof onButton === 'function') onButton('right', false);
    }
  }

  function clearAccumulators() {
    remDx = 0;
    remDy = 0;
    remWx = 0;
    remWy = 0;
    lastProcessMs = null;
  }

  function setEnabled(bool) {
    const next = Boolean(bool);
    if (enabled === next) return enabled;
    enabled = next;
    if (!enabled) {
      releaseHeldButtons();
      clearAccumulators();
    } else {
      clearAccumulators();
    }
    if (typeof onToggle === 'function') {
      onToggle(enabled);
    }
    return enabled;
  }

  function isEnabled() {
    return enabled;
  }

  function getConfig() {
    return { ...cfg };
  }

  function setConfig(patch) {
    cfg = normalizeConfig(patch, cfg);
    return getConfig();
  }

  function reset() {
    const wasEnabled = enabled;
    enabled = false;
    comboHoldStartMs = null;
    comboLatched = false;
    prevButtons = 0;
    releaseHeldButtons();
    clearAccumulators();
    if (wasEnabled && typeof onToggle === 'function') {
      onToggle(false);
    }
  }

  function processGamepadState(state, nowMs) {
    const s = readState(state);
    const ts = Number.isFinite(Number(nowMs)) ? Number(nowMs) : nowMsFallback();

    // Detecta combo contínuo Select (0x0020) + L1/LB (0x0100) com trava (latch) anti-flicker
    const comboHeld = (s.buttons & TOGGLE_COMBO_MASK) === TOGGLE_COMBO_MASK;
    let toggledThisFrame = false;

    if (comboHeld) {
      if (!comboLatched) {
        if (comboHoldStartMs === null) {
          comboHoldStartMs = ts;
        } else if (ts - comboHoldStartMs >= cfg.holdToggleMs) {
          comboLatched = true;
          toggledThisFrame = true;
          setEnabled(!enabled);
        }
      }
    } else {
      comboHoldStartMs = null;
      comboLatched = false;
    }

    if (!enabled) {
      prevButtons = s.buttons;
      return { consumed: false, active: false };
    }

    if (toggledThisFrame) {
      // Ao ligar neste frame, sincroniza prevButtons para evitar clique fantasma de botão já segurado
      prevButtons = s.buttons;
      lastProcessMs = ts;
      return { consumed: true, active: true };
    }

    let dtScale = 1;
    if (lastProcessMs !== null) {
      const dt = ts - lastProcessMs;
      if (dt > 0 && dt <= 100) {
        dtScale = Math.max(0.1, Math.min(3, dt / NOMINAL_FRAME_MS));
      }
    }
    lastProcessMs = ts;

    // 1. Analógico esquerdo -> cursor relativo com curva quadrática + precisão via LT > 110
    const lnx = normAxis(s.lx);
    const lny = normAxis(s.ly);
    const lMag = Math.hypot(lnx, lny);
    if (lMag > cfg.deadzone) {
      const eff = Math.min(1, (lMag - cfg.deadzone) / (1 - cfg.deadzone));
      const curved = eff * eff;
      const mult = s.lt > PRECISION_LT_THRESHOLD ? cfg.precisionFactor : 1;
      const step = curved * cfg.speed * mult * dtScale;
      const ux = lnx / lMag;
      const uy = lny / lMag;
      // ly positivo = cima no XInput -> dy negativo = cima na tela
      remDx += ux * step;
      remDy += -uy * step;
      const dx = Math.trunc(remDx);
      const dy = Math.trunc(remDy);
      remDx -= dx;
      remDy -= dy;
      if ((dx !== 0 || dy !== 0) && typeof onMoveRel === 'function') {
        onMoveRel(dx, dy);
      }
    } else {
      remDx = 0;
      remDy = 0;
    }

    // 2. Analógico direito -> rolagem suave (ry positivo = rolar para cima, padrão Windows WHEEL_DELTA)
    const rnx = normAxis(s.rx);
    const rny = normAxis(s.ry);
    const rMag = Math.hypot(rnx, rny);
    if (rMag > cfg.deadzone) {
      const eff = Math.min(1, (rMag - cfg.deadzone) / (1 - cfg.deadzone));
      const curved = eff * eff;
      const step = curved * cfg.scrollSpeed * dtScale;
      const ux = rnx / rMag;
      const uy = rny / rMag;
      remWx += ux * step;
      remWy += uy * step;
      const wx = Math.trunc(remWx);
      const wy = Math.trunc(remWy);
      remWx -= wx;
      remWy -= wy;
      if ((wx !== 0 || wy !== 0) && typeof onWheel === 'function') {
        onWheel(wx, wy);
      }
    } else {
      remWx = 0;
      remWy = 0;
    }

    // 3. Botões de ação com detecção de borda (suporta arrastar segurando A ou B)
    const aNow = (s.buttons & GAMEPAD_BUTTONS.A) !== 0;
    const aPrev = (prevButtons & GAMEPAD_BUTTONS.A) !== 0;
    if (aNow && !aPrev) {
      heldLeft = true;
      if (typeof onButton === 'function') onButton('left', true);
    } else if (!aNow && aPrev && heldLeft) {
      heldLeft = false;
      if (typeof onButton === 'function') onButton('left', false);
    }

    const bNow = (s.buttons & GAMEPAD_BUTTONS.B) !== 0;
    const bPrev = (prevButtons & GAMEPAD_BUTTONS.B) !== 0;
    if (bNow && !bPrev) {
      heldRight = true;
      if (typeof onButton === 'function') onButton('right', true);
    } else if (!bNow && bPrev && heldRight) {
      heldRight = false;
      if (typeof onButton === 'function') onButton('right', false);
    }

    const xNow = (s.buttons & GAMEPAD_BUTTONS.X) !== 0;
    const xPrev = (prevButtons & GAMEPAD_BUTTONS.X) !== 0;
    if (xNow && !xPrev) {
      if (typeof onShortcut === 'function') {
        onShortcut('double-click');
      } else if (typeof onButton === 'function') {
        onButton('left', true);
        onButton('left', false);
        onButton('left', true);
        onButton('left', false);
      }
    }

    const yNow = (s.buttons & GAMEPAD_BUTTONS.Y) !== 0;
    const yPrev = (prevButtons & GAMEPAD_BUTTONS.Y) !== 0;
    if (yNow && !yPrev && typeof onShortcut === 'function') {
      onShortcut('escape-or-kb');
    }

    const startNow = (s.buttons & GAMEPAD_BUTTONS.START) !== 0;
    const startPrev = (prevButtons & GAMEPAD_BUTTONS.START) !== 0;
    if (startNow && !startPrev && typeof onShortcut === 'function') {
      onShortcut('enter');
    }

    prevButtons = s.buttons;
    return { consumed: true, active: true };
  }

  return {
    setEnabled,
    isEnabled,
    getConfig,
    setConfig,
    reset,
    processGamepadState,
  };
}
