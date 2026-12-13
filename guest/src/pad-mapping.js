// KamiHub • Mapeamento comum ao Desktop, ao navegador e ao controle por toque.
//
// Módulo ES puro (sem dependências de DOM/Browser), 100% testável em Node e no WebView2.
// Produz exatamente o mesmo contrato `RemoteInputEvent::Gamepad(GamepadState)` consumido pelo
// `VirtualGamepadHub` (Xbox 360 e DualShock 4) via DataChannel `hid`.

/**
 * Estado canônico de controle idêntico a `kamihub_input::GamepadState` no daemon Rust.
 * Teclado, controle físico e toque compartilham este formato.
 *
 * @typedef {Object} GamepadState
 * @property {number} buttons Bitmask u16 XInput (sanitizado com `ALLOWED_GAMEPAD_BUTTON_MASK = 0xF3FF`).
 * @property {number} lt      Gatilho esquerdo analógico (`0..=255`).
 * @property {number} rt      Gatilho direito analógico (`0..=255`).
 * @property {number} lx      Analógico esquerdo X (`-32768..=32767`, positivo = direita).
 * @property {number} ly      Analógico esquerdo Y (`-32768..=32767`, positivo = cima).
 * @property {number} rx      Analógico direito X (`-32768..=32767`, positivo = direita).
 * @property {number} ry      Analógico direito Y (`-32768..=32767`, positivo = cima).
 */

/**
 * Constantes de bitmask de botões compatíveis com XInput / `kamihub_input::gamepad_buttons`.
 * O bit `0x0400` (`Guide` / `PS Home`) é intencionalmente omitido e bloqueado pela máscara `0xF3FF`.
 */
export const GAMEPAD_BUTTONS = Object.freeze({
  DPAD_UP: 0x0001,
  DPAD_DOWN: 0x0002,
  DPAD_LEFT: 0x0004,
  DPAD_RIGHT: 0x0008,
  START: 0x0010,
  BACK: 0x0020,
  LEFT_THUMB: 0x0040,
  RIGHT_THUMB: 0x0080,
  LEFT_SHOULDER: 0x0100,
  RIGHT_SHOULDER: 0x0200,
  A: 0x1000,
  B: 0x2000,
  X: 0x4000,
  Y: 0x8000,
});

/**
 * Máscara estrita de segurança P0: remove incondicionalmente `Guide/PS Home` (`0x0400`) e reservado (`0x0800`).
 */
export const ALLOWED_GAMEPAD_BUTTON_MASK = 0xf3ff;

/**
 * Estado perfeitamente neutro (todos os botões soltos, gatilhos e analógicos zerados).
 * @type {Readonly<GamepadState>}
 */
export const NEUTRAL_GAMEPAD_STATE = Object.freeze({
  buttons: 0,
  lt: 0,
  rt: 0,
  lx: 0,
  ly: 0,
  rx: 0,
  ry: 0,
});

export const VIRTUAL_PAD_AXIS_MAX = 32767;
export const VIRTUAL_PAD_AXIS_DIAG = Math.round(VIRTUAL_PAD_AXIS_MAX * Math.SQRT1_2); // 23170

export const VIRTUAL_PAD_STORAGE_KEY = 'kamihub-virtual-pad-map-v1';

/**
 * Códigos de teclado reservados ao SO/Kill-Switch/UI que jamais podem ser vinculados ao controle virtual.
 */
export const VIRTUAL_PAD_FORBIDDEN_CODES = new Set([
  'F12',
  'F11',
  'Escape',
  'MetaLeft',
  'MetaRight',
  'ContextMenu',
  'Unidentified',
  'AltLeft', 'AltRight', 'ControlLeft', 'ControlRight',
]);

const VALID_CODE_RE = /^[A-Za-z0-9_]{1,24}$/;

/**
 * Lista ordenada das 24 ações mapeáveis do Teclado → Controle Virtual.
 */
export const VIRTUAL_PAD_ACTIONS = Object.freeze([
  Object.freeze({ id: 'ls_up', labelX360: 'Analógico ↑', labelDs4: 'L3 ↑', group: 'Analógico Esq.', defaultCode: 'KeyW' }),
  Object.freeze({ id: 'ls_down', labelX360: 'Analógico ↓', labelDs4: 'L3 ↓', group: 'Analógico Esq.', defaultCode: 'KeyS' }),
  Object.freeze({ id: 'ls_left', labelX360: 'Analógico ←', labelDs4: 'L3 ←', group: 'Analógico Esq.', defaultCode: 'KeyA' }),
  Object.freeze({ id: 'ls_right', labelX360: 'Analógico →', labelDs4: 'L3 →', group: 'Analógico Esq.', defaultCode: 'KeyD' }),

  Object.freeze({ id: 'dpad_up', labelX360: 'D-Pad ↑', labelDs4: 'D-Pad ↑', group: 'D-Pad', defaultCode: 'ArrowUp' }),
  Object.freeze({ id: 'dpad_down', labelX360: 'D-Pad ↓', labelDs4: 'D-Pad ↓', group: 'D-Pad', defaultCode: 'ArrowDown' }),
  Object.freeze({ id: 'dpad_left', labelX360: 'D-Pad ←', labelDs4: 'D-Pad ←', group: 'D-Pad', defaultCode: 'ArrowLeft' }),
  Object.freeze({ id: 'dpad_right', labelX360: 'D-Pad →', labelDs4: 'D-Pad →', group: 'D-Pad', defaultCode: 'ArrowRight' }),

  Object.freeze({ id: 'x', labelX360: 'X', labelDs4: '□', group: 'Ações', defaultCode: 'KeyJ' }),
  Object.freeze({ id: 'a', labelX360: 'A', labelDs4: '×', group: 'Ações', defaultCode: 'KeyK' }),
  Object.freeze({ id: 'y', labelX360: 'Y', labelDs4: '△', group: 'Ações', defaultCode: 'KeyI' }),
  Object.freeze({ id: 'b', labelX360: 'B', labelDs4: '○', group: 'Ações', defaultCode: 'KeyL' }),

  Object.freeze({ id: 'lb', labelX360: 'LB', labelDs4: 'L1', group: 'Ombros/Gatilhos', defaultCode: 'KeyU' }),
  Object.freeze({ id: 'rb', labelX360: 'RB', labelDs4: 'R1', group: 'Ombros/Gatilhos', defaultCode: 'KeyO' }),
  Object.freeze({ id: 'lt', labelX360: 'LT', labelDs4: 'L2', group: 'Ombros/Gatilhos', defaultCode: 'KeyQ' }),
  Object.freeze({ id: 'rt', labelX360: 'RT', labelDs4: 'R2', group: 'Ombros/Gatilhos', defaultCode: 'KeyE' }),

  Object.freeze({ id: 'start', labelX360: 'Start', labelDs4: 'Options', group: 'Menu', defaultCode: 'Enter' }),
  Object.freeze({ id: 'back', labelX360: 'Back', labelDs4: 'Share', group: 'Menu', defaultCode: 'Backspace' }),
  Object.freeze({ id: 'rs_up', labelX360: 'Dir. ↑', labelDs4: 'R3 ↑', group: 'Analógico Dir.', defaultCode: 'KeyT' }),
  Object.freeze({ id: 'rs_down', labelX360: 'Dir. ↓', labelDs4: 'R3 ↓', group: 'Analógico Dir.', defaultCode: 'KeyG' }),
  Object.freeze({ id: 'rs_left', labelX360: 'Dir. ←', labelDs4: 'R3 ←', group: 'Analógico Dir.', defaultCode: 'KeyF' }),
  Object.freeze({ id: 'rs_right', labelX360: 'Dir. →', labelDs4: 'R3 →', group: 'Analógico Dir.', defaultCode: 'KeyH' }),
  Object.freeze({ id: 'l3', labelX360: 'L3', labelDs4: 'L3', group: 'Cliques', defaultCode: 'ShiftLeft' }),
  Object.freeze({ id: 'r3', labelX360: 'R3', labelDs4: 'R3', group: 'Cliques', defaultCode: 'KeyR' }),
]);

const ACTION_BY_ID = new Map(VIRTUAL_PAD_ACTIONS.map((a) => [a.id, a]));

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

/**
 * Sanitiza um `GamepadState` bruto:
 * - Aplica `ALLOWED_GAMEPAD_BUTTON_MASK` (`0xF3FF`) removendo `Guide`/`PS Home` (`0x0400`).
 * - Aplica clamp em `lt`/`rt` (`0..=255`) e `lx`/`ly`/`rx`/`ry` (`-32768..=32767`).
 *
 * @param {Partial<GamepadState>|null|undefined} raw
 * @returns {GamepadState}
 */
export function sanitizeGamepadState(raw) {
  if (!raw || typeof raw !== 'object') {
    return { ...NEUTRAL_GAMEPAD_STATE };
  }
  const rawButtons = Number(raw.buttons);
  const buttons = Number.isFinite(rawButtons)
    ? ((Math.trunc(rawButtons) & ALLOWED_GAMEPAD_BUTTON_MASK) >>> 0)
    : 0;
  return {
    buttons,
    lt: clampByte(raw.lt),
    rt: clampByte(raw.rt),
    lx: clampAxis(raw.lx),
    ly: clampAxis(raw.ly),
    rx: clampAxis(raw.rx),
    ry: clampAxis(raw.ry),
  };
}

/**
 * Retorna `true` se todos os botões, gatilhos e analógicos estiverem em repouso (`0`).
 * @param {GamepadState} state
 * @returns {boolean}
 */
export function isNeutralGamepadState(state) {
  if (!state || typeof state !== 'object') return true;
  return (
    state.buttons === 0 &&
    state.lt === 0 &&
    state.rt === 0 &&
    state.lx === 0 &&
    state.ly === 0 &&
    state.rx === 0 &&
    state.ry === 0
  );
}

// Same wire format for old hosts. Only releases travel reliably. A second
// HID snapshot bridges an isolated loss without queuing stale stick motion.
export function transmitPad(peer, state, control, { epoch, unplugged = false } = {}) {
  const old = peer.padTx;
  const previous = old && old.epoch === epoch && old.channel === peer.hidDc ? old.state : null;
  if (previous && old.unplugged === unplugged && statesEqual(previous, state)) return true;
  const reliable = unplugged || isNeutralGamepadState(state) || Boolean(previous?.buttons & ~state.buttons);
  const seq = (peer.virtualPadTxSeq || 0) + 1;
  peer.virtualPadTxSeq = seq;
  clearTimeout(old?.retry);
  const next = { state: { ...state }, epoch, unplugged, channel: peer.hidDc };
  const flags = epoch === undefined ? { unplugged } : { pad_epoch: epoch };
  const packet = JSON.stringify({ op: 'input', event: { Gamepad: state }, virtualPadSeq: seq, ...flags });
  const fast = () => {
    if (next.channel?.readyState !== 'open' || peer.hidDc !== next.channel || peer.interrupted || peer.closed) return false;
    try { next.channel.send(packet); return true; } catch { return false; }
  };
  const sent = fast();
  const confirmed = reliable && control({ type: 'virtual-pad-state', seq, state, ...flags });
  if (!sent && !confirmed) return false;
  peer.padTx = next;
  if (!reliable) {
    // Superseded samples cancel this timer. A held button or final partial
    // stick release gets one retry with the SAME seq, never a new command.
    const press = state.buttons & ~(previous?.buttons || 0);
    next.retry = setTimeout(() => {
      if (peer.padTx === next && peer.virtualPadTxSeq === seq) fast();
    }, press ? 8 : 40);
  }
  return true;
}

export function statesEqual(a, b) {
  return (
    a.buttons === b.buttons &&
    a.lt === b.lt &&
    a.rt === b.rt &&
    a.lx === b.lx &&
    a.ly === b.ly &&
    a.rx === b.rx &&
    a.ry === b.ry
  );
}

/**
 * Verifica se um `KeyboardEvent.code` é sintaticamente válido e não pertence à lista proibida.
 * @param {unknown} code
 * @returns {boolean}
 */
export function isValidVirtualPadCode(code) {
  if (typeof code !== 'string') return false;
  const clean = code.trim();
  if (!clean || VIRTUAL_PAD_FORBIDDEN_CODES.has(clean)) return false;
  return VALID_CODE_RE.test(clean);
}

/**
 * Cria uma cópia mutável do mapeamento padrão das 24 ações.
 * @returns {Record<string, string>}
 */
export function createDefaultVirtualPadMap() {
  const out = {};
  for (const action of VIRTUAL_PAD_ACTIONS) {
    out[action.id] = action.defaultCode;
  }
  return out;
}

/**
 * Normaliza um mapa de teclas salvo/recebido garantindo todas as 24 ações com códigos válidos,
 * não-proibidos e sem colisão entre ações.
 *
 * @param {unknown} raw
 * @returns {Record<string, string>}
 */
export function normalizeVirtualPadMap(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const result = {};
  const usedCodes = new Set();

  // Passe 1: aplica overrides válidos presentes em `raw`, evitando duplicatas.
  for (const action of VIRTUAL_PAD_ACTIONS) {
    const candidate = typeof src[action.id] === 'string' ? src[action.id].trim() : '';
    if (candidate === 'off' || (isValidVirtualPadCode(candidate) && !usedCodes.has(candidate))) {
      result[action.id] = candidate;
      usedCodes.add(candidate);
    }
  }

  // Passe 2: preenche ações restantes com o default próprio (se livre) ou default livre sem colisão.
  for (const action of VIRTUAL_PAD_ACTIONS) {
    if (result[action.id]) continue;
    if (!usedCodes.has(action.defaultCode)) {
      result[action.id] = action.defaultCode;
      usedCodes.add(action.defaultCode);
    } else {
      const fallback = VIRTUAL_PAD_ACTIONS.find((a) => !usedCodes.has(a.defaultCode));
      if (fallback) {
        result[action.id] = fallback.defaultCode;
        usedCodes.add(fallback.defaultCode);
      } else {
        result[action.id] = action.defaultCode;
      }
    }
  }

  return result;
}

const CODE_LABEL_MAP = Object.freeze({
  off: '—',
  Space: 'Espaço',
  Enter: 'Enter',
  NumpadEnter: 'Enter',
  Backspace: 'Bksp',
  Tab: 'Tab',
  ShiftLeft: 'LShift',
  ShiftRight: 'RShift',
  ControlLeft: 'LCtrl',
  ControlRight: 'RCtrl',
  AltLeft: 'LAlt',
  AltRight: 'AltGr',
  CapsLock: 'Caps',
  Delete: 'Del',
  Insert: 'Ins',
  Home: 'Home',
  End: 'End',
  PageUp: 'PgUp',
  PageDown: 'PgDn',
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
  Minus: '-',
  Equal: '=',
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  IntlBackslash: '\\',
  Slash: '/',
  Semicolon: ';',
  Quote: "'",
  Backquote: '`',
  Comma: ',',
  Period: '.',
  NumpadAdd: 'Num +',
  NumpadSubtract: 'Num -',
  NumpadMultiply: 'Num *',
  NumpadDivide: 'Num /',
  NumpadDecimal: 'Num .',
});

/**
 * Converte um `KeyboardEvent.code` em rótulo curto legível na UI pixel-art 16-bit.
 * Ex.: `KeyW -> "W"`, `ArrowUp -> "↑"`, `Enter -> "Enter"`, `Backspace -> "Bksp"`, `Space -> "Espaço"`.
 *
 * @param {string} code
 * @returns {string}
 */
export function formatVirtualPadCodeLabel(code) {
  if (typeof code !== 'string') return '';
  const clean = code.trim();
  if (!clean) return '';
  if (Object.hasOwn(CODE_LABEL_MAP, clean)) return CODE_LABEL_MAP[clean];
  const keyMatch = /^Key([A-Z])$/.exec(clean);
  if (keyMatch) return keyMatch[1];
  const digitMatch = /^Digit([0-9])$/.exec(clean);
  if (digitMatch) return digitMatch[1];
  const numpadMatch = /^Numpad([0-9])$/.exec(clean);
  if (numpadMatch) return `Num ${numpadMatch[1]}`;
  return clean.slice(0, 8);
}

/**
 * Calcula um [`GamepadState`] canônico a partir de um conjunto de `actionId`s ativos,
 * aplicando SOCD neutro em direções opostas, normalização diagonal (`±23170`) nos dois analógicos e sanitização `0xF3FF`.
 *
 * @param {Iterable<string>} pressedActions
 * @returns {GamepadState}
 */
export function computeGamepadStateFromActions(pressedActions) {
  const active = pressedActions instanceof Set ? pressedActions : new Set(pressedActions || []);

  // Analógico esquerdo com SOCD neutro (Up+Down -> 0, Left+Right -> 0) e normalização diagonal.
  const rawY = (active.has('ls_up') ? 1 : 0) - (active.has('ls_down') ? 1 : 0);
  const rawX = (active.has('ls_right') ? 1 : 0) - (active.has('ls_left') ? 1 : 0);
  const axisMag = rawX !== 0 && rawY !== 0 ? VIRTUAL_PAD_AXIS_DIAG : VIRTUAL_PAD_AXIS_MAX;
  const lx = rawX * axisMag;
  const ly = rawY * axisMag;
  const rightX = Number(active.has('rs_right')) - Number(active.has('rs_left'));
  const rightY = Number(active.has('rs_up')) - Number(active.has('rs_down'));
  const rightMag = rightX && rightY ? VIRTUAL_PAD_AXIS_DIAG : VIRTUAL_PAD_AXIS_MAX;

  // D-Pad com SOCD neutro (Up+Down -> neutro, Left+Right -> neutro).
  const dpUp = active.has('dpad_up');
  const dpDown = active.has('dpad_down');
  const dpLeft = active.has('dpad_left');
  const dpRight = active.has('dpad_right');

  let buttons = 0;
  if (dpUp && !dpDown) buttons |= GAMEPAD_BUTTONS.DPAD_UP;
  if (dpDown && !dpUp) buttons |= GAMEPAD_BUTTONS.DPAD_DOWN;
  if (dpLeft && !dpRight) buttons |= GAMEPAD_BUTTONS.DPAD_LEFT;
  if (dpRight && !dpLeft) buttons |= GAMEPAD_BUTTONS.DPAD_RIGHT;

  if (active.has('a')) buttons |= GAMEPAD_BUTTONS.A;
  if (active.has('b')) buttons |= GAMEPAD_BUTTONS.B;
  if (active.has('x')) buttons |= GAMEPAD_BUTTONS.X;
  if (active.has('y')) buttons |= GAMEPAD_BUTTONS.Y;
  if (active.has('lb')) buttons |= GAMEPAD_BUTTONS.LEFT_SHOULDER;
  if (active.has('rb')) buttons |= GAMEPAD_BUTTONS.RIGHT_SHOULDER;
  if (active.has('start')) buttons |= GAMEPAD_BUTTONS.START;
  if (active.has('back')) buttons |= GAMEPAD_BUTTONS.BACK;
  if (active.has('l3')) buttons |= GAMEPAD_BUTTONS.LEFT_THUMB;
  if (active.has('r3')) buttons |= GAMEPAD_BUTTONS.RIGHT_THUMB;

  const lt = active.has('lt') ? 255 : 0;
  const rt = active.has('rt') ? 255 : 0;

  return sanitizeGamepadState({
    buttons,
    lt,
    rt,
    lx,
    ly,
    rx: rightX * rightMag,
    ry: rightY * rightMag,
  });
}

/**
 * Controlador de Teclado → Controle Virtual com latência zero de polling,
 * baseado estritamente em `KeyboardEvent.code` (independente de layout ABNT2/US ou CapsLock).
 */
export class VirtualGamepadController {
  /**
   * @param {Object} [opts]
   * @param {Record<string, string>} [opts.map]
   * @param {(state: GamepadState) => void} [opts.onStateChange]
   * @param {(info: { actionId: string, label: string, labelX360: string, labelDs4: string, code: string }) => void} [opts.onActivity]
   * @param {(codes: string[], actions: string[]) => void} [opts.onPressedCodesChange]
   * @param {number} [opts.activityThrottleMs=1500]
   * @param {() => number} [opts.nowFn]
   */
  constructor({
    map,
    onStateChange,
    onActivity,
    onPressedCodesChange,
    activityThrottleMs = 1500,
    nowFn,
  } = {}) {
    this.enabled = false;
    this.map = normalizeVirtualPadMap(map);
    this._codeToAction = new Map();
    this._pressedCodes = new Set();
    this._state = { ...NEUTRAL_GAMEPAD_STATE };
    this._onStateChange = typeof onStateChange === 'function' ? onStateChange : null;
    this._onActivity = typeof onActivity === 'function' ? onActivity : null;
    this._onPressedCodesChange = typeof onPressedCodesChange === 'function' ? onPressedCodesChange : null;
    this._activityThrottleMs = Math.max(0, Number(activityThrottleMs));
    if (!Number.isFinite(this._activityThrottleMs)) {
      this._activityThrottleMs = 1500;
    }
    this._lastActivityAt = -Infinity;
    this._now = typeof nowFn === 'function' ? nowFn : () => Date.now();
    this._rebuildCodeIndex();
  }

  _rebuildCodeIndex() {
    this._codeToAction.clear();
    for (const action of VIRTUAL_PAD_ACTIONS) {
      const code = this.map[action.id];
      if (code && code !== 'off') {
        this._codeToAction.set(code, action.id);
      }
    }
  }

  _computeCurrentState() {
    if (this._pressedCodes.size === 0) {
      return { ...NEUTRAL_GAMEPAD_STATE };
    }
    const pressedActions = new Set();
    for (const code of this._pressedCodes) {
      const actionId = this._codeToAction.get(code);
      if (actionId) pressedActions.add(actionId);
    }
    return computeGamepadStateFromActions(pressedActions);
  }

  _emitPressedCodes() {
    if (!this._onPressedCodesChange) return;
    this._onPressedCodesChange(this.getPressedCodes(), this.getPressedActions());
  }

  /**
   * Informa se o código de tecla (`KeyboardEvent.code`) está vinculado a alguma ação do mapa atual.
   * @param {string} code
   * @returns {boolean}
   */
  isMappedCode(code) {
    return typeof code === 'string' && this._codeToAction.has(code);
  }

  /**
   * Retorna o `actionId` vinculado ao código de tecla, ou `null`.
   * @param {string} code
   * @returns {string|null}
   */
  getActionForCode(code) {
    return typeof code === 'string' ? this._codeToAction.get(code) || null : null;
  }

  /**
   * Retorna cópia do mapeamento atual (`actionId -> KeyboardEvent.code`).
   * @returns {Record<string, string>}
   */
  getMap() {
    return { ...this.map };
  }

  /**
   * Substitui o mapeamento atual (liberando teclas pressionadas antes da troca).
   * @param {unknown} rawMap
   * @returns {Record<string, string>}
   */
  setMap(rawMap) {
    this.releaseAll();
    this.map = normalizeVirtualPadMap(rawMap);
    this._rebuildCodeIndex();
    return this.getMap();
  }

  /**
   * Restaura o mapeamento padrão das 24 ações (liberando teclas pressionadas antes).
   * @returns {Record<string, string>}
   */
  resetMap() {
    return this.setMap(createDefaultVirtualPadMap());
  }

  /**
   * Liga ou desliga o modo Teclado → Controle Virtual.
   * Ao desligar (`false`), obrigatoriamente chama `releaseAll(true)` emitindo estado neutro.
   *
   * @param {boolean} next
   * @returns {boolean}
   */
  setEnabled(next) {
    const want = Boolean(next);
    if (!want) {
      this.enabled = false;
      this.releaseAll(true);
      return false;
    }
    this.enabled = true;
    return true;
  }

  /**
   * Processa `keydown` usando `KeyboardEvent.code` estrito.
   *
   * @param {string} code
   * @param {{ repeat?: boolean, ctrlKey?: boolean, altKey?: boolean, metaKey?: boolean }} [mods]
   * @returns {{ consumed: boolean, state: GamepadState, actionId: string|null }}
   */
  handleKeyDown(code, { repeat = false, ctrlKey = false, altKey = false, metaKey = false } = {}) {
    if (!this.enabled || ctrlKey || altKey || metaKey || typeof code !== 'string') {
      return { consumed: false, state: this.getState(), actionId: null };
    }
    const actionId = this._codeToAction.get(code) || null;
    if (!actionId) {
      return { consumed: false, state: this.getState(), actionId: null };
    }
    if (repeat) {
      return { consumed: true, state: this.getState(), actionId };
    }

    const alreadyPressed = this._pressedCodes.has(code);
    if (!alreadyPressed) {
      this._pressedCodes.add(code);
      this._emitPressedCodes();
    }

    const nextState = this._computeCurrentState();
    if (!statesEqual(this._state, nextState)) {
      this._state = nextState;
      this._onStateChange?.({ ...nextState });
    }

    if (!isNeutralGamepadState(nextState)) {
      const now = this._now();
      if (now - this._lastActivityAt >= this._activityThrottleMs) {
        this._lastActivityAt = now;
        const meta = ACTION_BY_ID.get(actionId);
        this._onActivity?.({
          actionId,
          label: meta ? meta.labelX360 : actionId,
          labelX360: meta ? meta.labelX360 : actionId,
          labelDs4: meta ? meta.labelDs4 : actionId,
          code,
        });
      }
    }

    return { consumed: true, state: this.getState(), actionId };
  }

  /**
   * Processa `keyup` usando `KeyboardEvent.code` estrito.
   *
   * @param {string} code
   * @returns {{ consumed: boolean, state: GamepadState }}
   */
  handleKeyUp(code) {
    if (typeof code !== 'string') {
      return { consumed: false, state: this.getState() };
    }
    const wasPressed = this._pressedCodes.delete(code);
    const mapped = this._codeToAction.has(code);
    if (!wasPressed && (!this.enabled || !mapped)) {
      return { consumed: false, state: this.getState() };
    }

    if (wasPressed) {
      this._emitPressedCodes();
      const nextState = this._computeCurrentState();
      if (!statesEqual(this._state, nextState)) {
        this._state = nextState;
        this._onStateChange?.({ ...nextState });
      }
    }

    return { consumed: wasPressed || (this.enabled && mapped), state: this.getState() };
  }

  /**
   * Libera todas as teclas pressionadas e emite `NEUTRAL_GAMEPAD_STATE`
   * se havia atividade ou se `forceEmit === true`.
   *
   * @param {boolean} [forceEmit=false]
   * @returns {GamepadState}
   */
  releaseAll(forceEmit = false) {
    const hadPressed = this._pressedCodes.size > 0;
    const hadNonNeutral = !isNeutralGamepadState(this._state);
    this._pressedCodes.clear();
    this._state = { ...NEUTRAL_GAMEPAD_STATE };

    if (hadPressed || forceEmit) {
      this._emitPressedCodes();
    }
    if (hadPressed || hadNonNeutral || forceEmit) {
      this._onStateChange?.({ ...NEUTRAL_GAMEPAD_STATE });
    }
    return this.getState();
  }

  /**
   * Rebinda uma ação para um novo `KeyboardEvent.code`.
   * - Rejeita códigos proibidos (`VIRTUAL_PAD_FORBIDDEN_CODES`) ou inválidos.
   * - Chama `releaseAll()` antes de atualizar o mapa.
   * - Se `code` já estiver vinculado a outra ação, executa swap limpo e retorna `{ ok: true, swappedWith }`.
   *
   * @param {string} actionId
   * @param {string} code
   * @returns {{ ok: boolean, swappedWith: string|null, reason?: string, map: Record<string, string> }}
   */
  setBinding(actionId, code) {
    if (!ACTION_BY_ID.has(actionId)) {
      return { ok: false, swappedWith: null, reason: 'invalid_action', map: this.getMap() };
    }
    const clean = typeof code === 'string' ? code.trim() : '';
    if (VIRTUAL_PAD_FORBIDDEN_CODES.has(clean)) {
      return { ok: false, swappedWith: null, reason: 'forbidden_code', map: this.getMap() };
    }
    if (!isValidVirtualPadCode(clean)) {
      return { ok: false, swappedWith: null, reason: 'invalid_code', map: this.getMap() };
    }

    this.releaseAll();

    const prevCode = this.map[actionId];
    if (prevCode === clean) {
      return { ok: true, swappedWith: null, map: this.getMap() };
    }

    const otherActionId = this._codeToAction.get(clean) || null;
    if (otherActionId && otherActionId !== actionId) {
      this.map[otherActionId] = prevCode;
    }
    this.map[actionId] = clean;
    this._rebuildCodeIndex();

    return {
      ok: true,
      swappedWith: otherActionId && otherActionId !== actionId ? otherActionId : null,
      map: this.getMap(),
    };
  }

  /**
   * Retorna uma cópia do último `GamepadState` calculado.
   * @returns {GamepadState}
   */
  getState() {
    return { ...this._state };
  }

  /**
   * Retorna `true` se há alguma tecla pressionada ou eixo/botão ativo.
   * @returns {boolean}
   */
  hasActiveInput() {
    return this._pressedCodes.size > 0 || !isNeutralGamepadState(this._state);
  }

  /**
   * Retorna os códigos (`KeyboardEvent.code`) atualmente pressionados.
   * @returns {string[]}
   */
  getPressedCodes() {
    return Array.from(this._pressedCodes);
  }

  /**
   * Retorna os `actionId`s atualmente pressionados.
   * @returns {string[]}
   */
  getPressedActions() {
    const out = [];
    for (const code of this._pressedCodes) {
      const actionId = this._codeToAction.get(code);
      if (actionId) out.push(actionId);
    }
    return out;
  }
}

export { formatVirtualPadCodeLabel as keyLabel };
export const PAD_ACTIONS = Object.freeze(VIRTUAL_PAD_ACTIONS.map(({ id }) => id));
export const IDENTITY_PAD_MAP = Object.freeze(Object.fromEntries(PAD_ACTIONS.map(id => [id, id])));
export const PAD_BUTTONS = Object.freeze({
  a: GAMEPAD_BUTTONS.A, b: GAMEPAD_BUTTONS.B, x: GAMEPAD_BUTTONS.X, y: GAMEPAD_BUTTONS.Y,
  lb: GAMEPAD_BUTTONS.LEFT_SHOULDER, rb: GAMEPAD_BUTTONS.RIGHT_SHOULDER,
  l3: GAMEPAD_BUTTONS.LEFT_THUMB, r3: GAMEPAD_BUTTONS.RIGHT_THUMB,
  start: GAMEPAD_BUTTONS.START, back: GAMEPAD_BUTTONS.BACK,
  dpad_up: GAMEPAD_BUTTONS.DPAD_UP, dpad_down: GAMEPAD_BUTTONS.DPAD_DOWN,
  dpad_left: GAMEPAD_BUTTONS.DPAD_LEFT, dpad_right: GAMEPAD_BUTTONS.DPAD_RIGHT,
});
const DIGITAL_ACTIONS = Object.keys(PAD_BUTTONS);

// Todos os modelos expõem as 24 ações, mesmo em jogos com poucos botões.
export function defaultKeyMap(presetId = 'full') {
  const keys = createDefaultVirtualPadMap();
  if (presetId === 'gba') {
    Object.assign(keys, {
      dpad_up: 'KeyW', dpad_down: 'KeyS', dpad_left: 'KeyA', dpad_right: 'KeyD',
      ls_up: 'ArrowUp', ls_down: 'ArrowDown', ls_left: 'ArrowLeft', ls_right: 'ArrowRight',
      lb: 'KeyQ', rb: 'KeyE', lt: 'KeyU', rt: 'KeyO',
    });
  } else if (presetId === 'ps2') {
    Object.assign(keys, {
      dpad_up: 'KeyT', dpad_down: 'KeyG', dpad_left: 'KeyF', dpad_right: 'KeyH',
      rs_up: 'ArrowUp', rs_down: 'ArrowDown', rs_left: 'ArrowLeft', rs_right: 'ArrowRight',
    });
  } else if (presetId === 'fight') {
    Object.assign(keys, {
      x: 'KeyU', y: 'KeyI', rb: 'KeyO', lb: 'KeyQ',
      a: 'KeyJ', b: 'KeyK', rt: 'KeyL', lt: 'KeyE',
    });
  }
  return keys;
}

// Intensidade de cada entrada física. O intervalo negativo do XInput tem um passo a mais.
function strength(s, id) {
  switch (id) {
    case 'lt': case 'rt': return s[id] / 255;
    case 'ls_right': return Math.max(0, s.lx / 32767);
    case 'ls_left': return Math.max(0, -s.lx / 32768);
    case 'ls_up': return Math.max(0, s.ly / 32767);
    case 'ls_down': return Math.max(0, -s.ly / 32768);
    case 'rs_right': return Math.max(0, s.rx / 32767);
    case 'rs_left': return Math.max(0, -s.rx / 32768);
    case 'rs_up': return Math.max(0, s.ry / 32767);
    case 'rs_down': return Math.max(0, -s.ry / 32768);
    default: return (s.buttons & PAD_BUTTONS[id]) ? 1 : 0;
  }
}

export function pressedPadActions(raw, threshold = 0.5) {
  const s = sanitizeGamepadState(raw);
  return PAD_ACTIONS.filter(id => strength(s, id) >= threshold);
}

// A chave é a saída no jogo. O valor é a entrada física ou "off".
// A calibração já ocorreu no dispositivo de origem.
export function remapPhysicalPad(raw, mapping = IDENTITY_PAD_MAP) {
  const s = sanitizeGamepadState(raw);
  if (!mapping || mapping === IDENTITY_PAD_MAP) return s;
  const value = id => strength(s, mapping[id] ?? id);
  const axis = (plus, minus) => {
    const signed = value(plus) - value(minus);
    return Math.round(signed * (signed < 0 ? 32768 : 32767)) || 0;
  };
  let buttons = 0;
  for (const id of DIGITAL_ACTIONS) if (value(id) >= 0.5) buttons |= PAD_BUTTONS[id];
  if ((buttons & 3) === 3) buttons &= ~3;
  if ((buttons & 12) === 12) buttons &= ~12;
  return {
    buttons, lt: Math.round(value('lt') * 255), rt: Math.round(value('rt') * 255),
    lx: axis('ls_right', 'ls_left'), ly: axis('ls_up', 'ls_down'),
    rx: axis('rs_right', 'rs_left'), ry: axis('rs_up', 'rs_down'),
  };
}

export function normalizePhysicalMap(raw) {
  const result = {};
  const seen = new Set();
  for (const id of PAD_ACTIONS) {
    const source = raw?.[id];
    if (source === 'off') result[id] = 'off';
    else if (typeof source === 'string' && Object.hasOwn(IDENTITY_PAD_MAP, source) && !seen.has(source)) {
      result[id] = source;
      seen.add(source);
    }
  }
  for (const id of PAD_ACTIONS) {
    if (!result[id]) result[id] = seen.has(id) ? 'off' : id;
  }
  return result;
}
