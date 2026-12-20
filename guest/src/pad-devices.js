import {
  PAD_ACTIONS, PAD_BUTTONS, VIRTUAL_PAD_ACTIONS, IDENTITY_PAD_MAP,
  NEUTRAL_GAMEPAD_STATE as neutral, defaultKeyMap, keyLabel, isValidVirtualPadCode,
  normalizeVirtualPadMap, normalizePhysicalMap, computeGamepadStateFromActions,
  remapPhysicalPad, sanitizeGamepadState, pressedPadActions, isNeutralGamepadState,
} from './pad-mapping.js?v=146';
import { autoCalibration, controls, normalizeSettings, tunePad, webPadKey } from './pad-calibration.js?v=146';
import { padArt } from './pad-art.js?v=146';
import { PRESETS } from './pad-layout.js?v=146';

const STORE_KEY = 'kamihub.guest.devices.v1';
const STANDARD = ['a','b','x','y','lb','rb',null,null,'back','start','l3','r3',
  'dpad_up','dpad_down','dpad_left','dpad_right'];

export function readBrowserPad(pad) {
  if (!pad || pad.connected === false || pad.mapping !== 'standard') return neutral;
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
  };
}

export function createPadDevices(container, { onState }) {
  function add(parent, tag, css = '', text = '') {
    const node = document.createElement(tag);
    if (css) node.className = css;
    if (text) node.textContent = text;
    if (tag === 'button') node.type = 'button';
    parent.append(node);
    return node;
  }
  function select(parent, name, css = '') {
    add(parent, 'select', 'pad-input' + css).setAttribute('aria-label', name);
  }
  container.replaceChildren();
  const root = add(container, 'div', 'kh-inputs');
  const row = add(root, 'div', 'kh-row');
  const tabs = add(row, 'div', 'kh-source');
  add(tabs, 'button', 'pad-btn', 'Teclado');
  add(tabs, 'button', 'pad-btn', 'Controle físico');
  select(row, 'Grupo de comandos', ' kh-group');
  const devices = add(root, 'div', 'kh-hardware');
  select(devices, 'Controle conectado');
  const details = add(devices, 'details');
  add(details, 'summary', '', 'Calibração e zona morta');
  const calibration = add(details, 'div', 'kh-row');
  add(calibration, 'button', 'pad-btn kh-auto', 'Automático');
  add(calibration, 'span').setAttribute('role', 'status');
  const meter = add(calibration, 'progress');
  meter.max = 100;
  meter.hidden = true;
  add(details, 'div', 'kh-sliders');
  add(details, 'button', 'pad-btn kh-default', 'Restaurar calibração');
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
  const auto = $('.kh-auto'), guide = $('details span'), progress = $('progress'), reset = $('.kh-bottom button');
  const listeners = new AbortController();
  const held = new Set();
  const profiles = new Map(), calibrations = new Map();
  let id = 'full', kind = 'xbox360', source = 'keys', target, selected, signature, settings;
  let active = false, playing = false, ready = false, frame, running, pendingReset = false;
  let lostFocus = false;
  let keyboard = neutral, physical = neutral, last = neutral;
  let rawPhysical = neutral, androidB = false, androidAllowed = true;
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
    selected = data?.selected;
  } catch { warning(); }
  if (!profiles.has(id)) profiles.set(id, profile(id));
  function save() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({
        selected, profiles: Object.fromEntries(profiles), calibrations: Object.fromEntries(calibrations),
      }));
    } catch { warning(); }
  }

  const groups = ['Ações', 'Ombros/Gatilhos', 'Analógico Esq.', 'Analógico Dir.', 'D-Pad', 'Menu e cliques'];
  for (const name of groups) group.add(new Option(name, name));
  const sliders = controls.map(([key, title, min, max]) => {
    const row = document.createElement('label');
    const output = document.createElement('output'), input = document.createElement('input');
    input.type = 'range';
    input.min = min;
    input.max = max;
    input.oninput = () => {
      settings[key] = Number(input.value);
      output.textContent = input.value + '%';
      calibrations.set(selected, settings);
      save();
    };
    row.append(title, output, input);
    $('.kh-sliders').append(row);
    return { key, input, output };
  });
  function tuning(message = '') {
    settings = calibrations.get(selected) || normalizeSettings();
    auto.disabled = picker.disabled;
    auto.textContent = running ? 'Cancelar' : 'Automático';
    guide.textContent = message;
    progress.hidden = !running;
    for (const { key, input, output } of sliders) {
      input.disabled = picker.disabled || !!running;
      input.value = settings[key];
      output.textContent = input.value + '%';
    }
    $('.kh-default').disabled = picker.disabled || !!running;
  }
  function endCalibration(message = '') {
    running = null;
    tuning(message);
  }
  $('.kh-default').onclick = () => {
    calibrations.delete(selected);
    save();
    tuning('Calibração restaurada.');
  };
  auto.onclick = () => {
    if (running) return endCalibration('Ajustes anteriores mantidos.');
    draw();
    running = autoCalibration();
    tuning('Deixe o controle em repouso.');
  };
  $('details').ontoggle = () => {
    if (!$('details').open && running) endCalibration();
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

  function show(mapped) {
    const down = pressedPadActions(mapped);
    for (const row of list.children) row.classList.toggle('is-pressed', down.includes(row.dataset.destination));
  }
  function publish() {
    if (active) show(source === 'keys' ? keyboard : physical);
    const next = playing ? mergePadStates(keyboard, physical) : neutral;
    if (Object.keys(neutral).some(key => last[key] !== next[key])) {
      last = next;
      onState(next);
    }
  }
  function clear() {
    held.clear();
    keyboard = physical = rawPhysical = neutral;
    androidB = false;
    ready = false;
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
    if (down && (!androidAllowed || !polling() || running || target ||
        document.querySelector('.pad-profile-dialog[open]'))) return;
    androidB = down;
    updatePhysical(rawPhysical);
  }
  function draw(message = '') {
    pendingReset = false;
    target = null;
    const keys = source === 'keys';
    hardware.hidden = keys;
    capture.hidden = true;
    choices.hidden = $('.kh-unbind').hidden = false;
    keysTab.setAttribute('aria-pressed', String(keys));
    padTab.setAttribute('aria-pressed', String(!keys));
    reset.textContent = keys ? 'Restaurar teclas' : 'Restaurar botões';
    tip.textContent = message || (keys ? 'Toque em um comando e aperte a nova tecla.' : 'Toque em um comando e aperte o botão ou mova o analógico.');
    list.replaceChildren();
    for (const a of VIRTUAL_PAD_ACTIONS) {
      if (group.value !== (['Menu','Cliques'].includes(a.group) ? 'Menu e cliques' : a.group)) continue;
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'pad-btn';
      row.dataset.destination = a.id;
      const artId = /^[lr]s_/.test(a.id) ? a.id.slice(0, 2) : a.id;
      const code = current()[source][a.id];
      const text = document.createElement('kbd');
      text.textContent = keys ? keyLabel(code) : label(code);
      row.append(padArt(artId, kind), label(a.id), text);
      row.onclick = () => {
        if (running) endCalibration();
        if (target === a.id) return draw();
        draw();
        clear();
        target = a.id;
        list.querySelector('[data-destination="' + target + '"]').setAttribute('aria-pressed', 'true');
        tip.textContent = label(target) + ' · ' + (keys ? 'Pressione uma tecla ou escolha abaixo.' : 'Pressione o botão ou escolha abaixo.');
        capture.hidden = false;
        const options = keys ? [...new Set([...Object.values(current().keys), ...Object.values(defaultKeyMap()),
          ...Array.from('ABCDEFGHIJKLMNOPQRSTUVWXYZ', c => 'Key' + c), ...Array.from('0123456789', c => 'Digit' + c), 'Space'])] : PAD_ACTIONS;
        choices.replaceChildren(new Option('Escolher entrada…', ''), ...options.filter(k => k !== 'off')
          .map(k => new Option(keys ? keyLabel(k) : label(k), k)));
        capture.scrollIntoView({ block: 'nearest' });
      };
      list.append(row);
    }
    show(keys ? keyboard : physical);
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
    current()[source] = source === 'keys' ? defaultKeyMap(current().preset) : { ...IDENTITY_PAD_MAP };
    clear();
    save();
    draw('Padrões restaurados.');
  };
  function switchSource(next) {
    source = next;
    if (running) endCalibration();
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
    clear();
    save();
    draw();
  };

  function key(event) {
    if ((!active && !playing) || document.hidden) return;
    const down = event.type === 'keydown';
    if (!down && held.delete(event.code)) {
      keyboard = computeGamepadStateFromActions(PAD_ACTIONS.filter(k => held.has(current().keys[k])));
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
      if (event.repeat || !isValidVirtualPadCode(event.code) || event.code === 'Tab') return;
      event.preventDefault();
      bind(event.code);
      return;
    }
    if (event.target.closest?.('button') && ['Enter','Space'].includes(event.code)) return;
    if (!PAD_ACTIONS.some(k => current().keys[k] === event.code)) return;
    event.preventDefault();
    if (event.repeat) return;
    held.add(event.code);
    keyboard = computeGamepadStateFromActions(PAD_ACTIONS.filter(k => held.has(current().keys[k])));
    publish();
  }
  function scan(now) {
    frame = null;
    if (!polling()) return;
    let all = [];
    try { all = Array.from(navigator.getGamepads?.() || []).filter(p => p && p.connected !== false); } catch { /* Permissão do navegador. */ }
    const pads = all.filter(p => p.mapping === 'standard');
    const next = JSON.stringify(pads.map(webPadKey)) + ':' + all.length;
    if (signature !== next) {
      signature = next;
      const was = selected;
      // Não entregue o jogo a outro controle só porque o escolhido saiu.
      if (!selected || (!playing && !pads.some(p => webPadKey(p) === selected))) {
        selected = pads.length ? webPadKey(pads[0]) : null;
      }
      picker.disabled = !pads.length;
      picker.replaceChildren(...pads.map(p => new Option((p.index + 1) + ' · ' + p.id, webPadKey(p))));
      if (pads.length) picker.value = selected;
      else picker.add(new Option(all.length ? 'Controle sem mapeamento padrão' : 'Conecte o controle e aperte um botão', ''));
      const available = pads.some(p => webPadKey(p) === selected);
      // O id do Android não corresponde ao índice da Gamepad API. Se houver
      // ambiguidade, só o controle selecionado pelo navegador tem autoridade.
      androidAllowed = all.length <= 1 && (!selected || available);
      if (!androidAllowed && androidB) {
        androidB = false;
        if (available && was === selected) updatePhysical(rawPhysical);
      }
      if (was !== selected || !available) {
        ready = false;
        updatePhysical(neutral);
      }
      endCalibration(running ? 'Controle alterado. Repita a medição.' : '');
    }
    const pad = pads.find(p => webPadKey(p) === selected);
    if (pad && !document.querySelector('.pad-profile-dialog[open]')) {
      const raw = readBrowserPad(pad);
      if (running) measure(raw, now);
      const tuned = tunePad(raw, selected, settings);
      if (!ready) ready = isNeutralGamepadState(tuned);
      if (ready && target) {
        const pressed = pressedPadActions(tuned, 0.62);
        if (pressed.length === 1) bind(pressed[0]);
        else if (pressed.length > 1) {
          ready = false;
          tip.textContent = 'Solte o controle e pressione só um comando.';
        }
      } else if (ready && !running) {
        updatePhysical(tuned);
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
    if (running) endCalibration('Medição pausada. Tente novamente.');
    if (target || pendingReset) draw();
    schedule();
  }
  const options = { signal: listeners.signal };
  window.addEventListener('keydown', key, options);
  window.addEventListener('keyup', key, options);
  window.addEventListener('blur', () => { lostFocus = true; pause(); }, options);
  window.addEventListener('focus', () => { lostFocus = false; schedule(); }, options);
  document.addEventListener('visibilitychange', pause, options);
  draw();
  return {
    androidButtonB,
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
      pause();
      listeners.abort();
      container.replaceChildren();
    },
  };
}
