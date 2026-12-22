import {
  PAD_ACTIONS, PAD_BUTTONS, VIRTUAL_PAD_ACTIONS, IDENTITY_PAD_MAP,
  NEUTRAL_GAMEPAD_STATE as neutral, defaultKeyMap, keyLabel, isValidVirtualPadCode,
  normalizeVirtualPadMap, normalizePhysicalMap, computeGamepadStateFromActions,
  remapPhysicalPad, sanitizeGamepadState, pressedPadActions, isNeutralGamepadState,
} from './pad-mapping.js?v=190';
import {
  autoCalibration, controls, SURGICAL_CONTROLS, normalizeSettings, tunePad, webPadKey,
  suggestDriftCalibration, drawStickCalibrationPreview,
} from './pad-calibration.js?v=190';
import { padArt } from './pad-art.js?v=190';
import { PRESETS } from './pad-layout.js?v=190';
import { mountGamepadHealthPanel } from './gamepad-health.js?v=190';
import { createGamepadMouseSimulator } from './gamepad-mouse.js?v=190';

const STORE_KEY = 'kamihub.guest.devices.v1';
const STANDARD = ['a','b','x','y','lb','rb',null,null,'back','start','l3','r3',
  'dpad_up','dpad_down','dpad_left','dpad_right'];

export const GENERIC_WIZARD_STEPS = Object.freeze([
  Object.freeze({ id: 'a', kind: 'button', label: 'A (Sul)' }),
  Object.freeze({ id: 'b', kind: 'button', label: 'B (Leste)' }),
  Object.freeze({ id: 'x', kind: 'button', label: 'X (Oeste)' }),
  Object.freeze({ id: 'y', kind: 'button', label: 'Y (Norte)' }),
  Object.freeze({ id: 'lb', kind: 'button', label: 'L1 / LB' }),
  Object.freeze({ id: 'rb', kind: 'button', label: 'R1 / RB' }),
  Object.freeze({ id: 'lt', kind: 'trigger', label: 'L2 / LT' }),
  Object.freeze({ id: 'rt', kind: 'trigger', label: 'R2 / RT' }),
  Object.freeze({ id: 'back', kind: 'button', label: 'Select / Back' }),
  Object.freeze({ id: 'start', kind: 'button', label: 'Start / Options' }),
  Object.freeze({ id: 'ls', kind: 'stick', label: 'Analógico Esq (mova p/ direita e cima)' }),
  Object.freeze({ id: 'rs', kind: 'stick', label: 'Analógico Dir (mova p/ direita e cima)' }),
]);

export function createTpsRe5KeyboardMap() {
  return normalizeVirtualPadMap({
    ls_up: 'KeyW', ls_down: 'KeyS', ls_left: 'KeyA', ls_right: 'KeyD',
    a: 'ShiftLeft', b: 'KeyC', x: 'KeyE', y: 'Tab',
    lb: 'KeyQ', rb: 'KeyF', lt: 'KeyZ', rt: 'KeyX',
    l3: 'KeyV', r3: 'KeyB', start: 'Enter', back: 'Backspace',
    dpad_up: 'Digit1', dpad_down: 'Digit2', dpad_left: 'Digit3', dpad_right: 'Digit4',
    rs_up: 'ArrowUp', rs_down: 'ArrowDown', rs_left: 'ArrowLeft', rs_right: 'ArrowRight',
  });
}

export function swapSwitchFaceButtons(physicalMap) {
  const next = normalizePhysicalMap(physicalMap);
  const prevA = next.a;
  next.a = next.b;
  next.b = prevA;
  const prevX = next.x;
  next.x = next.y;
  next.y = prevX;
  return next;
}

function normalizeMouseConfig(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const sens = Number(src.sens);
  return {
    enabled: Boolean(src.enabled),
    sens: Number.isFinite(sens) ? Math.max(0.3, Math.min(3.0, Math.round(sens * 10) / 10)) : 1.0,
    invertX: Boolean(src.invertX),
    invertY: Boolean(src.invertY),
  };
}

function readGenericInput(pad, entry) {
  if (!entry || !pad) return 0;
  if (entry.kind === 'button') {
    const b = pad.buttons?.[entry.index];
    return b ? (Number.isFinite(b.value) ? b.value : Number(Boolean(b.pressed))) : 0;
  }
  if (entry.kind === 'axis') {
    const val = Number(pad.axes?.[entry.index] ?? 0);
    const base = Number(entry.rest ?? 0);
    const delta = (val - base) * (entry.dir >= 0 ? 1 : -1);
    return Math.max(0, Math.min(1, delta / Math.max(0.3, 1 - Math.abs(base))));
  }
  return 0;
}

function readGenericPad(pad, genericMap) {
  if (!pad || pad.connected === false || !genericMap || typeof genericMap !== 'object') return neutral;
  let buttons = 0;
  const digitalIds = ['a', 'b', 'x', 'y', 'lb', 'rb', 'back', 'start', 'l3', 'r3',
    'dpad_up', 'dpad_down', 'dpad_left', 'dpad_right'];
  for (const id of digitalIds) {
    if (readGenericInput(pad, genericMap[id]) >= 0.5) buttons |= PAD_BUTTONS[id];
  }
  const lt = Math.round(255 * readGenericInput(pad, genericMap.lt));
  const rt = Math.round(255 * readGenericInput(pad, genericMap.rt));
  const readStick = entry => {
    if (!entry) return [0, 0];
    const xRaw = Number(pad.axes?.[entry.xAxis] ?? 0);
    const yRaw = Number(pad.axes?.[entry.yAxis] ?? 0);
    const x = Math.max(-1, Math.min(1, xRaw * (entry.xSign || 1)));
    const y = Math.max(-1, Math.min(1, yRaw * (entry.ySign || -1)));
    return [Math.round(32767 * x), Math.round(32767 * y)];
  };
  const [lx, ly] = readStick(genericMap.ls);
  const [rx, ry] = readStick(genericMap.rs);
  return sanitizeGamepadState({ buttons, lt, rt, lx, ly, rx, ry });
}

export function readBrowserPad(pad, genericMap = null) {
  if (!pad || pad.connected === false) return neutral;
  if (genericMap && typeof genericMap === 'object') return readGenericPad(pad, genericMap);
  if (pad.mapping !== 'standard') return neutral;
  const value = i => pad.buttons[i]?.value ?? Number(!!pad.buttons[i]?.pressed);
  let buttons = 0;
  STANDARD.forEach((id, i) => {
    if (id && (pad.buttons[i]?.pressed || value(i) >= 0.5)) buttons |= PAD_BUTTONS[id];
  });
  const [x, y, u, v] = pad.axes;
  return sanitizeGamepadState({
    buttons, lt: 255 * value(6), rt: 255 * value(7),
    lx: 32767 * x, ly: -32767 * y, rx: 32767 * u, ry: -32767 * v,
  });
}

// Mantenha os dois eixos de cada analógico na mesma fonte.
export function mergePadStates(first, second) {
  const a = sanitizeGamepadState(first);
  const b = sanitizeGamepadState(second);
  a.buttons |= b.buttons;
  if ((a.buttons & 3) === 3) a.buttons &= ~3;
  if ((a.buttons & 12) === 12) a.buttons &= ~12;
  for (const [x, y] of [['lx', 'ly'], ['rx', 'ry']]) {
    if (b[x] ** 2 + b[y] ** 2 > a[x] ** 2 + a[y] ** 2) {
      a[x] = b[x];
      a[y] = b[y];
    }
  }
  a.lt = Math.max(a.lt, b.lt);
  a.rt = Math.max(a.rt, b.rt);
  return a;
}

function profile(id, saved) {
  const preset = Object.hasOwn(PRESETS, id) ? id :
    (Object.hasOwn(PRESETS, saved?.preset) ? saved.preset : 'full');
  return {
    preset,
    keys: normalizeVirtualPadMap(saved?.keys ?? defaultKeyMap(preset)),
    physical: normalizePhysicalMap(saved?.physical),
    mouse: normalizeMouseConfig(saved?.mouse),
    tpsRe5Alias: Boolean(saved?.tpsRe5Alias),
  };
}

export function createPadDevices(container, {
  onState,
  onMouseMoveRel = null,
  onMouseButton = null,
  onMouseWheel = null,
  onMouseShortcut = null,
  onGamepadMouseToggle = null,
  nativeProbeUrl = null,
} = {}) {
  function add(parent, tag, css = '', text = '') {
    const node = document.createElement(tag);
    if (css) node.className = css;
    if (text) node.textContent = text;
    if (tag === 'button') node.type = 'button';
    parent.append(node);
    return node;
  }
  function select(parent, name, css = '') {
    const node = add(parent, 'select', 'pad-input' + css);
    node.setAttribute('aria-label', name);
    return node;
  }
  function makeCheck(parent, title, css = 'pad-check') {
    const lbl = add(parent, 'label', css);
    const input = document.createElement('input');
    input.type = 'checkbox';
    lbl.append(input, title);
    return { lbl, input };
  }

  container.replaceChildren();
  const root = add(container, 'div', 'kh-inputs');
  const row = add(root, 'div', 'kh-row');
  const tabs = add(row, 'div', 'kh-source');
  add(tabs, 'button', 'pad-btn', 'Teclado');
  add(tabs, 'button', 'pad-btn', 'Controle físico');
  select(row, 'Grupo de comandos', ' kh-group');

  // --- Painel Teclado + Mouse → Analógico Dir (Feature #8) ---
  const mouseBox = add(root, 'div', 'kh-mouse-box');
  const mouseHead = add(mouseBox, 'div', 'kh-row kh-mouse-head');
  const mouseEnable = makeCheck(mouseHead, '🖱 Mouse → Analógico Dir (Câmera + RT/LT)');
  const tpsPresetBtn = add(mouseHead, 'button', 'pad-btn kh-tps-btn', '🧟 Preset TPS / RE5');
  const mouseControls = add(mouseBox, 'div', 'kh-row kh-mouse-controls');
  const mouseSensLabel = add(mouseControls, 'label', 'kh-mouse-sens');
  const mouseSensOut = add(mouseSensLabel, 'output', '', '1.0×');
  const mouseSensRange = add(mouseSensLabel, 'input', '');
  mouseSensRange.type = 'range';
  mouseSensRange.min = '0.3';
  mouseSensRange.max = '3.0';
  mouseSensRange.step = '0.1';
  mouseSensRange.setAttribute('aria-label', 'Sensibilidade do mouse');
  mouseSensLabel.prepend('Sens. ');
  const mouseInvX = makeCheck(mouseControls, 'Inv. X');
  const mouseInvY = makeCheck(mouseControls, 'Inv. Y');
  const mouseHint = add(mouseBox, 'p', 'kh-mouse-hint',
    'Clique no vídeo p/ travar mira (ESC solta) · Esq=R2 · Dir=L2 · Meio=R3 · Roda=D-Pad ↑↓');

  // --- Painel Controle Físico (Features #3 e #22) ---
  const devices = add(root, 'div', 'kh-hardware');
  select(devices, 'Controle conectado');

  const quickActions = add(devices, 'div', 'kh-row kh-pad-tools');
  const wizardStartBtn = add(quickActions, 'button', 'pad-btn kh-wizard-btn', '🧭 Assistente 15s (Controle Genérico)');
  const switchSwapBtn = add(quickActions, 'button', 'pad-btn kh-switch-btn', '⇄ Inverter A↔B e X↔Y (Switch)');
  const padMouseBtn = add(quickActions, 'button', 'pad-btn kh-pad-mouse-btn', '🖱 Modo Mouse (Select+L1)');
  padMouseBtn.setAttribute('aria-pressed', 'false');
  padMouseBtn.title = 'Usar o controle físico como mouse do PC (segure Select + L1 por 0,35s p/ alternar)';

  // Assistente visual passo-a-passo 15s
  const wizardBox = add(devices, 'div', 'kh-wizard');
  wizardBox.hidden = true;
  const wizardStatus = add(wizardBox, 'div', 'kh-wizard-step');
  wizardStatus.setAttribute('role', 'status');
  const wizardProg = add(wizardBox, 'progress', 'kh-wizard-prog');
  wizardProg.max = GENERIC_WIZARD_STEPS.length;
  wizardProg.value = 0;
  const wizardRow = add(wizardBox, 'div', 'kh-row kh-wizard-actions');
  const wizardSkipBtn = add(wizardRow, 'button', 'pad-btn', 'Pular');
  const wizardCancelBtn = add(wizardRow, 'button', 'pad-btn', 'Cancelar');

  // Calibração cirúrgica anti-drift
  const details = add(devices, 'details');
  add(details, 'summary', '', 'Calibração cirúrgica e zona morta');
  const calibration = add(details, 'div', 'kh-row kh-cal-actions');
  add(calibration, 'button', 'pad-btn kh-auto', 'Automático');
  const driftBtn = add(calibration, 'button', 'pad-btn kh-drift-btn', '🎯 Auto-Medir Drift (2s)');
  add(calibration, 'span').setAttribute('role', 'status');
  const meter = add(calibration, 'progress');
  meter.max = 100;
  meter.hidden = true;

  // Visualização 2D Bruto vs Calibrado (Stick E e Stick D)
  const previewRow = add(details, 'div', 'kh-cal-canvases');
  const leftCanvas = add(previewRow, 'canvas', 'kh-cal-canvas');
  leftCanvas.width = 124;
  leftCanvas.height = 124;
  leftCanvas.setAttribute('aria-label', 'Prévia 2D do analógico esquerdo');
  const rightCanvas = add(previewRow, 'canvas', 'kh-cal-canvas');
  rightCanvas.width = 124;
  rightCanvas.height = 124;
  rightCanvas.setAttribute('aria-label', 'Prévia 2D do analógico direito');
  add(previewRow, 'div', 'kh-cal-legend', '■ Vermelho: Bruto · ■ Ciano: Calibrado · Tracejado: Booster');

  add(details, 'div', 'kh-sliders');
  add(details, 'button', 'pad-btn kh-default', 'Restaurar calibração');
  const healthHost = add(details, 'div', 'kh-health-host');

  add(root, 'div', 'kh-instruction').setAttribute('role', 'status');
  add(root, 'div', 'kh-list');
  const mapping = add(root, 'div', 'kh-row kh-capture');
  select(mapping, 'Escolher entrada');
  add(mapping, 'button', 'pad-btn kh-unbind', 'Desativar');
  add(mapping, 'button', 'pad-btn kh-cancel', 'Cancelar');
  const bottom = add(root, 'div', 'kh-row kh-bottom');
  add(bottom, 'span', '', 'Teste local');
  add(bottom, 'button', 'pad-btn');
  add(root, 'span', 'kh-warning').setAttribute('role', 'alert');

  const $ = selector => container.querySelector(selector);
  const [keysTab, padTab] = container.querySelectorAll('.kh-source button');
  const group = $('.kh-group'), hardware = $('.kh-hardware'), picker = $('select[aria-label="Controle conectado"]');
  const tip = $('.kh-instruction'), list = $('.kh-list'), capture = $('.kh-capture'), choices = $('select[aria-label="Escolher entrada"]');
  const auto = $('.kh-auto'), guide = $('details span'), progress = $('details progress'), reset = $('.kh-bottom button');

  const listeners = new AbortController();
  const held = new Set();
  const healthPanel = mountGamepadHealthPanel({
    container: healthHost,
    nativeProbeUrl: nativeProbeUrl || null,
  });
  const gamepadMouse = createGamepadMouseSimulator({
    onMoveRel: (dx, dy) => onMouseMoveRel?.(dx, dy),
    onButton: (btn, down) => onMouseButton?.(btn, down),
    onWheel: (wx, wy) => onMouseWheel?.(wx, wy),
    onShortcut: (kind) => onMouseShortcut?.(kind),
    onToggle: (on) => {
      padMouseBtn.setAttribute('aria-pressed', String(on));
      padMouseBtn.textContent = on ? '🖱 Mouse ATIVO (Select+L1)' : '🖱 Modo Mouse (Select+L1)';
      if (on) updatePhysical(neutral);
      onGamepadMouseToggle?.(on);
    },
  });
  padMouseBtn.onclick = () => gamepadMouse.setEnabled(!gamepadMouse.isEnabled());
  const profiles = new Map(), calibrations = new Map(), genericMaps = new Map();
  let id = 'full', kind = 'xbox360', source = 'keys', target, selected, signature, settings;
  let active = false, playing = false, ready = false, frame, running, pendingReset = false;
  let driftRun = null; // { startAt, samples: [] }
  let wizard = null;   // { padId, stepIdx, map, baseline, waitingRelease, stickFirstAxis }
  let lostFocus = false;
  let keyboard = neutral, mouseState = neutral, physical = neutral, last = neutral;
  let rawPhysical = neutral, lastRawPad = neutral, androidB = false, androidAllowed = true;
  let mouseButtons = 0, mouseLt = 0, mouseRt = 0, mouseRx = 0, mouseRy = 0;
  let mouseWheelDir = 0, mouseWheelTimer = null, mouseDecayTimer = null;

  const current = () => profiles.get(id);
  const byId = Object.fromEntries(VIRTUAL_PAD_ACTIONS.map(a => [a.id, a]));
  const label = action => action === 'off' ? '—' : byId[action][kind === 'ds4' ? 'labelDs4' : 'labelX360'];
  const warning = () => { $('.kh-warning').textContent = 'Armazenamento indisponível. Ajustes válidos só nesta sessão.'; };

  try {
    const data = JSON.parse(localStorage.getItem(STORE_KEY));
    for (const [key, value] of Object.entries(data?.profiles || {}).slice(0, 32)) {
      if (Object.hasOwn(PRESETS, key) || /^custom-[a-f0-9]{1,32}$/.test(key)) profiles.set(key, profile(key, value));
    }
    for (const [key, value] of Object.entries(data?.calibrations || {}).slice(0, 64)) {
      if (/^web:\d{1,2}:.{1,120}$/.test(key)) calibrations.set(key, normalizeSettings(value));
    }
    for (const [padId, map] of Object.entries(data?.genericMaps || {}).slice(0, 32)) {
      if (typeof padId === 'string' && padId.length <= 160 && map && typeof map === 'object') {
        genericMaps.set(padId, map);
      }
    }
    selected = data?.selected;
  } catch { warning(); }
  if (!profiles.has(id)) profiles.set(id, profile(id));

  function save() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({
        selected,
        profiles: Object.fromEntries(profiles),
        calibrations: Object.fromEntries(calibrations),
        genericMaps: Object.fromEntries(genericMaps),
      }));
    } catch { warning(); }
  }

  const groups = ['Ações', 'Ombros/Gatilhos', 'Analógico Esq.', 'Analógico Dir.', 'D-Pad', 'Menu e cliques'];
  for (const name of groups) group.add(new Option(name, name));

  // Sliders base + cirúrgicos anti-drift
  const sliders = controls.map(([key, title, min, max]) => {
    const r = document.createElement('label');
    const output = document.createElement('output'), input = document.createElement('input');
    input.type = 'range';
    input.min = min;
    input.max = max;
    input.oninput = () => {
      const val = Number(input.value);
      settings[key] = val;
      if (key === 'leftZone') {
        const dz = Math.round(Math.min(45, val)) / 100;
        settings.leftDeadzoneX = dz;
        settings.leftDeadzoneY = dz;
      } else if (key === 'rightZone') {
        const dz = Math.round(Math.min(45, val)) / 100;
        settings.rightDeadzoneX = dz;
        settings.rightDeadzoneY = dz;
      }
      output.textContent = val + '%';
      calibrations.set(selected, settings);
      syncSurgicalInputs();
      save();
    };
    r.append(title, output, input);
    $('.kh-sliders').append(r);
    return { key, input, output };
  });

  const surgicalSliders = SURGICAL_CONTROLS.map((spec) => {
    const r = document.createElement('label');
    r.className = 'kh-surgical-slider';
    const output = document.createElement('output'), input = document.createElement('input');
    input.type = 'range';
    input.min = spec.min;
    input.max = spec.max;
    input.oninput = () => {
      const pct = Number(input.value);
      settings[spec.key] = Math.round((pct / spec.scale) * 1000) / 1000;
      output.textContent = pct + spec.unit;
      calibrations.set(selected, settings);
      save();
    };
    r.append(spec.label, output, input);
    $('.kh-sliders').append(r);
    return { spec, input, output };
  });

  function syncSurgicalInputs() {
    for (const { spec, input, output } of surgicalSliders) {
      const val = Number.isFinite(settings?.[spec.key]) ? Math.round(settings[spec.key] * spec.scale) : spec.fallback;
      input.value = val;
      output.textContent = val + spec.unit;
    }
  }

  function renderStickCanvases(rawSample = neutral, tunedSample = neutral) {
    if (!details.open) return;
    drawStickCalibrationPreview(
      leftCanvas,
      { x: rawSample.lx, y: rawSample.ly },
      { x: tunedSample.lx, y: tunedSample.ly },
      { dzX: settings?.leftDeadzoneX ?? 0.1, dzY: settings?.leftDeadzoneY ?? 0.1, outer: settings?.leftOuter ?? 1, label: 'ESQ' },
    );
    drawStickCalibrationPreview(
      rightCanvas,
      { x: rawSample.rx, y: rawSample.ry },
      { x: tunedSample.rx, y: tunedSample.ry },
      { dzX: settings?.rightDeadzoneX ?? 0.1, dzY: settings?.rightDeadzoneY ?? 0.1, outer: settings?.rightOuter ?? 1, label: 'DIR' },
    );
  }

  function tuning(message = '') {
    settings = calibrations.get(selected) || normalizeSettings();
    const busy = Boolean(running || driftRun);
    auto.disabled = picker.disabled || Boolean(driftRun);
    auto.textContent = running ? 'Cancelar' : 'Automático';
    driftBtn.disabled = picker.disabled || Boolean(running);
    driftBtn.textContent = driftRun ? 'Cancelar drift' : '🎯 Auto-Medir Drift (2s)';
    guide.textContent = message;
    progress.hidden = !busy;
    for (const { key, input, output } of sliders) {
      input.disabled = picker.disabled || busy;
      input.value = settings[key];
      output.textContent = input.value + '%';
    }
    for (const { input } of surgicalSliders) {
      input.disabled = picker.disabled || busy;
    }
    syncSurgicalInputs();
    $('.kh-default').disabled = picker.disabled || busy;
    renderStickCanvases(lastRawPad, rawPhysical);
  }

  function endCalibration(message = '') {
    running = null;
    driftRun = null;
    tuning(message);
  }

  $('.kh-default').onclick = () => {
    calibrations.delete(selected);
    save();
    tuning('Calibração restaurada.');
  };

  auto.onclick = () => {
    if (running) return endCalibration('Ajustes anteriores mantidos.');
    driftRun = null;
    draw();
    running = autoCalibration();
    tuning('Deixe o controle em repouso.');
  };

  driftBtn.onclick = () => {
    if (driftRun) return endCalibration('Medição de drift cancelada.');
    running = null;
    draw();
    driftRun = { startAt: performance.now(), samples: [] };
    progress.value = 0;
    tuning('Solte os analógicos por 2 s para medir o drift…');
  };

  details.ontoggle = () => {
    if (!details.open && (running || driftRun)) endCalibration();
    if (details.open) renderStickCanvases(lastRawPad, rawPhysical);
  };

  function measure(raw, now) {
    running.sample(raw, now);
    progress.value = running.progress;
    if (running.phase === 'done') {
      calibrations.set(selected, normalizeSettings(running.result));
      save();
      endCalibration('Calibração concluída.');
    } else if (running.phase === 'error') endCalibration(running.error);
    else if (running.phase === 'move') {
      const pending = ['left', 'right', 'lt', 'rt'].filter(k => !running[k]);
      const names = { left: 'esquerdo', right: 'direito', lt: label('lt'), rt: label('rt') };
      const text = 'Gire os analógicos e aperte os gatilhos. ' +
        (pending.length ? 'Faltam ' + pending.map(k => names[k]).join(', ') : 'Quase lá!');
      if (guide.textContent !== text) guide.textContent = text;
    } else if (running.phase === 'release' && guide.textContent !== 'Solte tudo.') guide.textContent = 'Solte tudo.';
  }

  function measureDrift(raw, now) {
    const elapsed = now - driftRun.startAt;
    driftRun.samples.push({ lx: raw.lx, ly: raw.ly, rx: raw.rx, ry: raw.ry });
    progress.value = Math.min(100, Math.round((elapsed / 2000) * 100));
    if (elapsed < 2000) return;
    const suggestion = suggestDriftCalibration(driftRun.samples);
    if (!suggestion) {
      endCalibration('Poucas amostras coletadas. Tente novamente.');
      return;
    }
    const next = normalizeSettings({ ...settings, ...suggestion });
    calibrations.set(selected, next);
    save();
    const lxp = Math.round(next.leftDeadzoneX * 100);
    const lyp = Math.round(next.leftDeadzoneY * 100);
    const rxp = Math.round(next.rightDeadzoneX * 100);
    const ryp = Math.round(next.rightDeadzoneY * 100);
    endCalibration(`Drift aplicado · Esq X:${lxp}% Y:${lyp}% · Dir X:${rxp}% Y:${ryp}%.`);
  }

  // -------------------- Assistente 15s (Controle Genérico Bluetooth/USB) --------------------

  function snapshotPad(pad) {
    return {
      buttons: Array.from(pad.buttons || [], b => Number.isFinite(b?.value) ? b.value : Number(Boolean(b?.pressed))),
      axes: Array.from(pad.axes || [], a => Number(a) || 0),
    };
  }

  function updateWizardUi() {
    wizardBox.hidden = !wizard;
    wizardStartBtn.setAttribute('aria-pressed', String(Boolean(wizard)));
    if (!wizard) return;
    const step = GENERIC_WIZARD_STEPS[wizard.stepIdx];
    wizardProg.value = wizard.stepIdx;
    if (step.kind === 'stick') {
      const sub = wizard.stickFirstAxis == null ? 'mova para a DIREITA' : 'agora mova para CIMA';
      wizardStatus.textContent = `Passo ${wizard.stepIdx + 1}/${GENERIC_WIZARD_STEPS.length} · ${step.label.split(' (')[0]} (${sub})`;
    } else {
      wizardStatus.textContent = `Passo ${wizard.stepIdx + 1}/${GENERIC_WIZARD_STEPS.length} · Aperte ${step.label}`;
    }
  }

  function stopWizard(message = '') {
    wizard = null;
    updateWizardUi();
    if (message) tip.textContent = message;
  }

  function finishWizard() {
    if (!wizard) return;
    genericMaps.set(wizard.padId, wizard.map);
    save();
    const count = Object.keys(wizard.map).length;
    stopWizard(`Assistente concluído! ${count} comandos salvos para este controle.`);
    ready = false;
  }

  function advanceWizard(pad) {
    if (!wizard) return;
    wizard.stepIdx += 1;
    wizard.stickFirstAxis = null;
    wizard.stickFirstSign = 1;
    if (wizard.stepIdx >= GENERIC_WIZARD_STEPS.length) {
      finishWizard();
      return;
    }
    wizard.baseline = pad ? snapshotPad(pad) : null;
    wizard.waitingRelease = true;
    updateWizardUi();
  }

  function tickWizard(pad) {
    if (!wizard || !pad || pad.id !== wizard.padId) return;
    const snap = snapshotPad(pad);
    if (!wizard.baseline) {
      wizard.baseline = snap;
      return;
    }
    const base = wizard.baseline;
    const maxBtnDelta = Math.max(0, ...snap.buttons.map((v, i) => Math.abs(v - (base.buttons[i] ?? 0))));
    const maxAxisDelta = Math.max(0, ...snap.axes.map((v, i) => Math.abs(v - (base.axes[i] ?? 0))));

    if (wizard.waitingRelease) {
      if (maxBtnDelta < 0.2 && maxAxisDelta < 0.25) {
        wizard.waitingRelease = false;
        wizard.baseline = snap;
      }
      return;
    }

    const step = GENERIC_WIZARD_STEPS[wizard.stepIdx];
    if (step.kind === 'stick') {
      let bestAxis = -1, bestDelta = 0.55;
      for (let i = 0; i < snap.axes.length; i++) {
        if (i === wizard.stickFirstAxis) continue;
        const d = Math.abs(snap.axes[i] - (base.axes[i] ?? 0));
        if (d > bestDelta) {
          bestDelta = d;
          bestAxis = i;
        }
      }
      if (bestAxis !== -1) {
        const diff = snap.axes[bestAxis] - (base.axes[bestAxis] ?? 0);
        const sign = diff >= 0 ? 1 : -1;
        if (wizard.stickFirstAxis == null) {
          wizard.stickFirstAxis = bestAxis;
          wizard.stickFirstSign = sign;
          wizard.waitingRelease = true;
          updateWizardUi();
        } else {
          wizard.map[step.id] = {
            xAxis: wizard.stickFirstAxis,
            xSign: wizard.stickFirstSign,
            yAxis: bestAxis,
            ySign: sign,
          };
          advanceWizard(pad);
        }
      }
      return;
    }

    // Botão ou gatilho: detecta botão digital/analógico primeiro, depois eixo/hat-switch
    let bestBtn = -1, bestBtnDelta = 0.55;
    for (let i = 0; i < snap.buttons.length; i++) {
      const d = snap.buttons[i] - (base.buttons[i] ?? 0);
      if (d > bestBtnDelta) {
        bestBtnDelta = d;
        bestBtn = i;
      }
    }
    if (bestBtn !== -1) {
      wizard.map[step.id] = { kind: 'button', index: bestBtn };
      advanceWizard(pad);
      return;
    }
    let bestAxis = -1, bestAxisDelta = 0.55;
    for (let i = 0; i < snap.axes.length; i++) {
      const d = Math.abs(snap.axes[i] - (base.axes[i] ?? 0));
      if (d > bestAxisDelta) {
        bestAxisDelta = d;
        bestAxis = i;
      }
    }
    if (bestAxis !== -1) {
      const diff = snap.axes[bestAxis] - (base.axes[bestAxis] ?? 0);
      wizard.map[step.id] = {
        kind: 'axis',
        index: bestAxis,
        dir: diff >= 0 ? 1 : -1,
        rest: base.axes[bestAxis] ?? 0,
      };
      advanceWizard(pad);
    }
  }

  wizardStartBtn.onclick = () => {
    if (wizard) {
      stopWizard('Assistente 15s cancelado.');
      return;
    }
    const all = listConnectedPads();
    const pad = all.find(p => webPadKey(p) === selected) || all[0];
    if (!pad) {
      tip.textContent = 'Conecte o controle e aperte um botão antes de iniciar o Assistente 15s.';
      return;
    }
    if (running || driftRun) endCalibration();
    draw();
    clear();
    wizard = {
      padId: pad.id,
      stepIdx: 0,
      map: {},
      baseline: snapshotPad(pad),
      waitingRelease: false,
      stickFirstAxis: null,
      stickFirstSign: 1,
    };
    updateWizardUi();
  };

  wizardSkipBtn.onclick = () => {
    const pad = listConnectedPads().find(p => p.id === wizard?.padId);
    advanceWizard(pad);
  };

  wizardCancelBtn.onclick = () => stopWizard('Assistente 15s cancelado.');

  switchSwapBtn.onclick = () => {
    current().physical = swapSwitchFaceButtons(current().physical);
    clear();
    save();
    draw('Botões A↔B e X↔Y invertidos (layout Switch).');
  };

  // -------------------- Motor Mouse → Analógico Dir (Feature #8) --------------------

  function syncMouseUi() {
    const m = current().mouse;
    mouseEnable.input.checked = m.enabled;
    mouseSensRange.value = String(m.sens);
    mouseSensOut.textContent = m.sens.toFixed(1) + '×';
    mouseInvX.input.checked = m.invertX;
    mouseInvY.input.checked = m.invertY;
    mouseControls.hidden = !m.enabled;
    mouseHint.hidden = !m.enabled;
  }

  function rebuildMouseState() {
    let buttons = mouseButtons;
    if (mouseWheelDir < 0) buttons |= PAD_BUTTONS.dpad_up;
    else if (mouseWheelDir > 0) buttons |= PAD_BUTTONS.dpad_down;
    mouseState = sanitizeGamepadState({
      buttons,
      lt: mouseLt,
      rt: mouseRt,
      lx: 0,
      ly: 0,
      rx: Math.round(mouseRx * 32767),
      ry: Math.round(mouseRy * 32767),
    });
    publish();
  }

  function resetMouseState() {
    clearTimeout(mouseDecayTimer);
    clearTimeout(mouseWheelTimer);
    mouseDecayTimer = mouseWheelTimer = null;
    mouseButtons = mouseLt = mouseRt = mouseRx = mouseRy = mouseWheelDir = 0;
    mouseState = neutral;
  }

  function scheduleMouseDecay() {
    clearTimeout(mouseDecayTimer);
    mouseDecayTimer = setTimeout(() => {
      mouseRx *= 0.45;
      mouseRy *= 0.45;
      if (Math.hypot(mouseRx, mouseRy) < 0.04) {
        mouseRx = mouseRy = 0;
        mouseDecayTimer = null;
        rebuildMouseState();
        return;
      }
      rebuildMouseState();
      mouseDecayTimer = setTimeout(() => {
        mouseRx = mouseRy = 0;
        mouseDecayTimer = null;
        rebuildMouseState();
      }, 16);
    }, 16);
  }

  function mouseLockTarget() {
    return container.closest('#guest-stage') || document.getElementById('guest-stage') || document.body;
  }

  function onMouseStageDown(event) {
    if (!playing || !current().mouse.enabled || document.hidden) return;
    if (event.target?.closest?.('.pad-editor, .pad-hud-bar, .pt-root, .pad-key, button, select, input')) return;
    const stageEl = mouseLockTarget();
    if (stageEl && document.pointerLockElement !== stageEl) {
      stageEl.requestPointerLock?.();
    }
    if (document.pointerLockElement !== stageEl) return;
    event.preventDefault();
    if (event.button === 0) mouseRt = 255;
    else if (event.button === 2) mouseLt = 255;
    else if (event.button === 1) mouseButtons |= PAD_BUTTONS.r3;
    rebuildMouseState();
  }

  function onMouseUp(event) {
    if (!playing || !current().mouse.enabled) return;
    let changed = false;
    if (event.button === 0 && mouseRt) { mouseRt = 0; changed = true; }
    else if (event.button === 2 && mouseLt) { mouseLt = 0; changed = true; }
    else if (event.button === 1 && (mouseButtons & PAD_BUTTONS.r3)) { mouseButtons &= ~PAD_BUTTONS.r3; changed = true; }
    if (changed) rebuildMouseState();
  }

  function onMouseMove(event) {
    if (!playing || !current().mouse.enabled || document.hidden) return;
    const stageEl = mouseLockTarget();
    if (document.pointerLockElement !== stageEl) return;
    const m = current().mouse;
    const scale = 0.045 * m.sens;
    const dx = (Number(event.movementX) || 0) * scale * (m.invertX ? -1 : 1);
    const dy = -(Number(event.movementY) || 0) * scale * (m.invertY ? -1 : 1);
    mouseRx = Math.max(-1, Math.min(1, mouseRx * 0.35 + dx));
    mouseRy = Math.max(-1, Math.min(1, mouseRy * 0.35 + dy));
    rebuildMouseState();
    scheduleMouseDecay();
  }

  function onMouseWheel(event) {
    if (!playing || !current().mouse.enabled || document.hidden) return;
    const stageEl = mouseLockTarget();
    if (document.pointerLockElement !== stageEl) return;
    event.preventDefault();
    mouseWheelDir = event.deltaY < 0 ? -1 : event.deltaY > 0 ? 1 : 0;
    if (!mouseWheelDir) return;
    rebuildMouseState();
    clearTimeout(mouseWheelTimer);
    mouseWheelTimer = setTimeout(() => {
      mouseWheelDir = 0;
      mouseWheelTimer = null;
      rebuildMouseState();
    }, 90);
  }

  function onMouseContextMenu(event) {
    if (playing && current().mouse.enabled) {
      event.preventDefault();
    }
  }

  function onPointerLockChange() {
    const stageEl = mouseLockTarget();
    if (document.pointerLockElement !== stageEl) {
      resetMouseState();
      publish();
    }
  }

  mouseEnable.input.onchange = () => {
    current().mouse.enabled = mouseEnable.input.checked;
    if (!current().mouse.enabled && document.pointerLockElement) {
      document.exitPointerLock?.();
    }
    resetMouseState();
    save();
    syncMouseUi();
  };
  mouseSensRange.oninput = () => {
    current().mouse.sens = Number(mouseSensRange.value);
    mouseSensOut.textContent = current().mouse.sens.toFixed(1) + '×';
    save();
  };
  mouseInvX.input.onchange = () => { current().mouse.invertX = mouseInvX.input.checked; save(); };
  mouseInvY.input.onchange = () => { current().mouse.invertY = mouseInvY.input.checked; save(); };

  tpsPresetBtn.onclick = () => {
    current().keys = createTpsRe5KeyboardMap();
    current().mouse = { ...current().mouse, enabled: true };
    current().tpsRe5Alias = true;
    clear();
    save();
    syncMouseUi();
    draw('Preset TPS / RE5 aplicado: WASD + Mouse (Câmera/L2/R2) + Shift=A + E/R=X + Tab=Y.');
  };

  // -------------------- Publicação e leitura --------------------

  function show(mapped) {
    const down = pressedPadActions(mapped);
    for (const r of list.children) r.classList.toggle('is-pressed', down.includes(r.dataset.destination));
  }
  function publish() {
    const kbAndMouse = mergePadStates(keyboard, mouseState);
    if (active) show(source === 'keys' ? kbAndMouse : physical);
    const next = playing ? mergePadStates(kbAndMouse, physical) : neutral;
    if (Object.keys(neutral).some(key => last[key] !== next[key])) {
      last = next;
      onState(next);
    }
  }
  function clear() {
    held.clear();
    resetMouseState();
    keyboard = physical = rawPhysical = neutral;
    androidB = false;
    ready = false;
    if (document.pointerLockElement === mouseLockTarget()) {
      try { document.exitPointerLock?.(); } catch {}
    }
    publish();
  }
  function updatePhysical(tuned) {
    rawPhysical = tuned;
    // B de fallback e B da Gamepad API são o mesmo botão antes do remapeamento.
    const raw = androidB ? { ...tuned, buttons: tuned.buttons | PAD_BUTTONS.b } : tuned;
    const mapped = remapPhysicalPad(raw, current().physical);
    if (Object.keys(neutral).some(k => physical[k] !== mapped[k])) {
      physical = mapped;
      publish();
    }
  }
  function androidButtonB(down) {
    if (typeof down !== 'boolean' || down === androidB || !playing) return;
    if (down && (!androidAllowed || !polling() || running || driftRun || wizard || target ||
        document.querySelector('.pad-profile-dialog[open]'))) return;
    androidB = down;
    updatePhysical(rawPhysical);
  }
  function draw(message = '') {
    pendingReset = false;
    target = null;
    const keysMode = source === 'keys';
    hardware.hidden = keysMode;
    mouseBox.hidden = !keysMode;
    syncMouseUi();
    capture.hidden = true;
    choices.hidden = $('.kh-unbind').hidden = false;
    keysTab.setAttribute('aria-pressed', String(keysMode));
    padTab.setAttribute('aria-pressed', String(!keysMode));
    reset.textContent = keysMode ? 'Restaurar teclas' : 'Restaurar botões';
    tip.textContent = message || (keysMode
      ? 'Toque em um comando e aperte a nova tecla.'
      : 'Toque em um comando e aperte o botão ou mova o analógico.');
    list.replaceChildren();
    for (const a of VIRTUAL_PAD_ACTIONS) {
      if (group.value !== (['Menu','Cliques'].includes(a.group) ? 'Menu e cliques' : a.group)) continue;
      const r = document.createElement('button');
      r.type = 'button';
      r.className = 'pad-btn';
      r.dataset.destination = a.id;
      const artId = /^[lr]s_/.test(a.id) ? a.id.slice(0, 2) : a.id;
      const code = current()[source][a.id];
      const text = document.createElement('kbd');
      text.textContent = keysMode ? keyLabel(code) : label(code);
      r.append(padArt(artId, kind), label(a.id), text);
      r.onclick = () => {
        if (running || driftRun) endCalibration();
        if (wizard) stopWizard();
        if (target === a.id) return draw();
        draw();
        clear();
        target = a.id;
        list.querySelector('[data-destination="' + target + '"]').setAttribute('aria-pressed', 'true');
        tip.textContent = label(target) + ' · ' + (keysMode ? 'Pressione uma tecla ou escolha abaixo.' : 'Pressione o botão ou escolha abaixo.');
        capture.hidden = false;
        const options = keysMode ? [...new Set([...Object.values(current().keys), ...Object.values(defaultKeyMap()),
          ...Array.from('ABCDEFGHIJKLMNOPQRSTUVWXYZ', c => 'Key' + c), ...Array.from('0123456789', c => 'Digit' + c), 'Space', 'Tab', 'ShiftLeft'])] : PAD_ACTIONS;
        choices.replaceChildren(new Option('Escolher entrada…', ''), ...options.filter(k => k !== 'off')
          .map(k => new Option(keysMode ? keyLabel(k) : label(k), k)));
        capture.scrollIntoView({ block: 'nearest' });
      };
      list.append(r);
    }
    show(keysMode ? mergePadStates(keyboard, mouseState) : physical);
  }
  function bind(code) {
    if (!target || !code) return;
    const map = current()[source];
    const other = code !== 'off' && PAD_ACTIONS.find(k => k !== target && map[k] === code);
    if (other) map[other] = map[target];
    map[target] = code;
    save();
    clear();
    draw(other ? 'Entradas trocadas entre ' + label(target) + ' e ' + label(other) + '.' :
      label(target) + (code === 'off' ? ' desativado.' : ' configurado.'));
  }
  choices.onchange = () => bind(choices.value);
  $('.kh-unbind').onclick = () => bind('off');
  $('.kh-cancel').onclick = () => draw();
  reset.onclick = () => {
    if (!pendingReset) {
      draw('Só este perfil vai mudar. Toque novamente para confirmar.');
      reset.textContent = 'Confirmar restauração';
      pendingReset = true;
      capture.hidden = false;
      choices.hidden = $('.kh-unbind').hidden = true;
      return;
    }
    if (source === 'keys') {
      current().keys = defaultKeyMap(current().preset);
      current().mouse = normalizeMouseConfig(null);
      current().tpsRe5Alias = false;
    } else {
      current().physical = { ...IDENTITY_PAD_MAP };
    }
    clear();
    save();
    draw('Padrões restaurados.');
  };
  function switchSource(next) {
    source = next;
    if (running || driftRun) endCalibration();
    if (wizard) stopWizard();
    clear();
    draw();
    schedule();
  }
  group.onchange = () => draw();
  keysTab.onclick = () => switchSource('keys');
  padTab.onclick = () => switchSource('physical');
  picker.onchange = () => {
    selected = picker.value;
    signature = null;
    if (wizard) stopWizard();
    clear();
    save();
    draw();
  };

  function pressedKeyboardActions() {
    const map = current().keys;
    const actions = PAD_ACTIONS.filter(k => held.has(map[k]));
    // No preset TPS / RE5, a tecla R também aciona X (Recarregar) se não estiver ocupada por outra ação.
    if (current().tpsRe5Alias && held.has('KeyR') && !PAD_ACTIONS.some(k => map[k] === 'KeyR')) {
      actions.push('x');
    }
    return actions;
  }

  function key(event) {
    if ((!active && !playing) || document.hidden) return;
    const down = event.type === 'keydown';
    if (!down && held.delete(event.code)) {
      keyboard = computeGamepadStateFromActions(pressedKeyboardActions());
      publish();
      return;
    }
    if (!down || event.ctrlKey || event.altKey || event.metaKey || event.isComposing ||
        event.target.closest?.('textarea, input, [contenteditable], .pad-profile-dialog')) return;
    if (active && (target || pendingReset) && event.code === 'Escape') {
      event.preventDefault();
      return draw();
    }
    if (event.target.closest?.('select') || (active && source !== 'keys')) return;
    if (active && target) {
      if (event.repeat || !isValidVirtualPadCode(event.code)) return;
      event.preventDefault();
      bind(event.code);
      return;
    }
    if (event.target.closest?.('button') && ['Enter','Space'].includes(event.code)) return;
    const isMapped = PAD_ACTIONS.some(k => current().keys[k] === event.code) ||
      (current().tpsRe5Alias && event.code === 'KeyR');
    if (!isMapped) return;
    event.preventDefault();
    if (event.repeat) return;
    held.add(event.code);
    keyboard = computeGamepadStateFromActions(pressedKeyboardActions());
    publish();
  }

  function listConnectedPads() {
    try {
      return Array.from(navigator.getGamepads?.() || []).filter(p => p && p.connected !== false);
    } catch {
      return [];
    }
  }

  let healthUpdated = 0;
  function scan(now) {
    frame = null;
    if (!polling()) return;
    const all = listConnectedPads();
    const next = JSON.stringify(all.map(p => [webPadKey(p), p.mapping, genericMaps.has(p.id)]));
    if (signature !== next) {
      signature = next;
      const was = selected;
      if (!selected || (!playing && !all.some(p => webPadKey(p) === selected))) {
        selected = all.length ? webPadKey(all[0]) : null;
      }
      picker.disabled = !all.length;
      picker.replaceChildren(...all.map(p => {
        const tag = p.mapping === 'standard' ? '' : genericMaps.has(p.id) ? ' · Genérico ✓' : ' · Genérico';
        return new Option((p.index + 1) + ' · ' + p.id + tag, webPadKey(p));
      }));
      if (all.length) picker.value = selected;
      else picker.add(new Option('Conecte o controle e aperte um botão', ''));
      const available = all.some(p => webPadKey(p) === selected);
      androidAllowed = all.length <= 1 && (!selected || available);
      if (!androidAllowed && androidB) {
        androidB = false;
        if (available && was === selected) updatePhysical(rawPhysical);
      }
      if (was !== selected || !available) {
        ready = false;
        updatePhysical(neutral);
      }
      endCalibration(running || driftRun ? 'Controle alterado. Repita a medição.' : '');
    }
    const pad = all.find(p => webPadKey(p) === selected);
    if (pad && !document.querySelector('.pad-profile-dialog[open]')) {
      if (wizard) {
        tickWizard(pad);
        schedule();
        return;
      }
      const gMap = pad.mapping === 'standard' ? null : genericMaps.get(pad.id) || null;
      const raw = readBrowserPad(pad, gMap);
      lastRawPad = raw;
      healthPanel.monitor.recordSample(raw, now);
      if (active && now-healthUpdated >= 160) {
        healthPanel.update();
        healthUpdated=now;
      }
      if (running) measure(raw, now);
      else if (driftRun) measureDrift(raw, now);
      const tuned = tunePad(raw, selected, settings);
      renderStickCanvases(raw, tuned);
      if (!ready) ready = isNeutralGamepadState(tuned);
      if (ready && target) {
        const pressed = pressedPadActions(tuned, 0.62);
        if (pressed.length === 1) bind(pressed[0]);
        else if (pressed.length > 1) {
          ready = false;
          tip.textContent = 'Solte o controle e pressione só um comando.';
        }
      } else if (ready && !running && !driftRun) {
        const gmRes = gamepadMouse.processGamepadState(raw, now);
        if (gmRes.consumed) updatePhysical(neutral);
        else updatePhysical(tuned);
      }
    }
    schedule();
  }
  function polling() {
    return !lostFocus && !document.hidden && (playing || (active && source === 'physical'));
  }
  function schedule() {
    if (frame != null) cancelAnimationFrame(frame);
    frame = polling() ? requestAnimationFrame(scan) : null;
  }
  function pause() {
    clear();
    if (running || driftRun) endCalibration('Medição pausada. Tente novamente.');
    if (wizard) stopWizard();
    if (target || pendingReset) draw();
    schedule();
  }

  const options = { signal: listeners.signal };
  window.addEventListener('keydown', key, options);
  window.addEventListener('keyup', key, options);
  window.addEventListener('mousedown', onMouseStageDown, options);
  window.addEventListener('mouseup', onMouseUp, options);
  window.addEventListener('mousemove', onMouseMove, options);
  window.addEventListener('wheel', onMouseWheel, { signal: listeners.signal, passive: false });
  window.addEventListener('contextmenu', onMouseContextMenu, options);
  document.addEventListener('pointerlockchange', onPointerLockChange, options);
  window.addEventListener('blur', () => { lostFocus = true; pause(); }, options);
  window.addEventListener('focus', () => { lostFocus = false; schedule(); }, options);
  document.addEventListener('visibilitychange', pause, options);
  draw();
  return {
    androidButtonB,
    releaseAll: clear,
    setProfile(next) {
      if (!profiles.has(next)) profiles.set(next, profile(next));
      id = next;
      pause();
      draw();
    },
    setKind(next) {
      if (kind === next) return;
      kind = next;
      draw();
    },
    setPlaying(value) { playing = value; pause(); },
    setActive(value) { active = value; signature = null; pause(); },
    cloneProfile(from, to) { profiles.set(to, profile(to, profiles.get(from))); save(); },
    removeProfile(key) { profiles.delete(key); save(); },
    resetProfile(key) {
      profiles.set(key, profile(key, { preset: profiles.get(key)?.preset }));
      clear();
      save();
      draw();
    },
    destroy() {
      playing = active = false;
      gamepadMouse.reset();
      healthPanel.destroy?.();
      pause();
      listeners.abort();
      container.replaceChildren();
    },
  };
}
