import { statesEqual } from './pad-mapping.js?v=153';
import { padArt } from './pad-art.js?v=153';
import {
  ACTIONS, STICKS, PRESETS, PROFILE_STORE, createProfile, loadProfiles, controlBox,
  controlName, faceLabel, profileName, clamp, stickMotion, touchesToState,
  padGroupFor, padGroupLabel, applyPadGroupDrag, alignPadGroup,
} from './pad-layout.js?v=153';

// Coalesce touch motion only. A button edge or pointer up always wins over
// the pending position, even at 240 Hz or when the browser suspends timers.
export function touchSender(emit, schedule = setTimeout, cancel = clearTimeout) {
  let last, pending, timer;
  function flush() {
    timer = undefined;
    const state = pending;
    pending = null;
    if (!state || (last && statesEqual(last, state))) return;
    last = state;
    emit(state);
  }
  function reset() {
    cancel(timer);
    timer = pending = last = undefined;
  }
  function push(state, motion = false) {
    pending = state;
    if (motion && last && state.buttons === last.buttons && state.lt === last.lt && state.rt === last.rt) {
      if (timer === undefined) timer = schedule(flush, 8);
    } else {
      cancel(timer);
      flush();
    }
  }
  return { push, reset };
}

function element(tag, className, ...content) {
  const node = document.createElement(tag);
  node.className = className;
  node.append(...content);
  return node;
}
const group = (cls, ...children) => element('div', cls, ...children);
const label = (name, control) => element('label', 'pad-field', element('span', 'pad-label', name), control);
function button(title, callback, cls = '') {
  const node = element('button', 'pad-btn ' + cls, title);
  node.type = 'button';
  node.onclick = callback;
  return node;
}
function list(title, callback) {
  const node = element('select', 'pad-input');
  node.setAttribute('aria-label', title);
  node.onchange = () => callback(node.value);
  return node;
}
function checkbox(title, callback) {
  const input = element('input', '');
  input.type = 'checkbox';
  input.onchange = () => callback(input.checked);
  return element('label', 'pad-check', input, title);
}
function renderArt(action, kind) {
  const directional = action.startsWith('ls_') || action.startsWith('rs_');
  const cap = padArt(directional ? action.slice(0, 2) : action, kind);
  const face = group('pad-face', cap);
  if (action === 'ls' || action === 'rs') {
    face.classList.add('pad-stick');
    face.prepend(padArt(action + '_base', kind));
  } else if (directional || ['back', 'start', 'l3', 'r3'].includes(action)) {
    const name = action === 'back' && kind === 'ds4' ? 'Share'
      : action === 'start' && kind === 'ds4' ? 'Options'
      : faceLabel(kind === 'ds4' ? 'ps2' : 'full', action);
    face.classList.add('pad-captioned');
    face.append(element('span', 'pad-caption', name));
  }
  face.setAttribute('aria-hidden', 'true');
  return { face, cap };
}

export function createPadEditor({ stage, onState, onMode, bindDevices, mediaButton }) {
  let stored;
  try { stored = JSON.parse(localStorage.getItem(PROFILE_STORE)); } catch {}
  const store = loadProfiles(stored);
  const current = () => store.profiles[store.active];
  let mode = 'off';
  let testing = false;
  let groupMode = false;
  let grant = null;
  let drag = null;
  let selected = 'a';
  let orientation;
  const undo = [];
  const redo = [];
  const touches = new Map();
  const keys = new Map();
  const listeners = new AbortController();
  const listen = (node, event, handler) => node.addEventListener(event, handler, { signal: listeners.signal });
  const dialog = element('dialog', 'pad-editor');
  dialog.id = 'pad-editor';
  dialog.setAttribute('aria-label', 'Layout dos controles');
  const profile = list('Perfil do jogo', activate);
  profile.id = 'pad-profile';
  const add = button('+ Perfil', () => ask('add'));
  const manage = button('Opções do perfil', () => ask('options'), 'pad-options');
  manage.title = 'Opções do perfil';
  manage.setAttribute('aria-label', manage.textContent);
  manage.textContent = '⋯';
  const exit = button('Fechar', close);
  const tabTouch = button('Toque', () => panel(false));
  const tabDevices = button('Teclado e controle', () => panel(true));
  const tabs = group('pad-tabs', tabTouch, tabDevices);
  const header = element('header', 'pad-head',
    group('pad-profiles', profile, add, manage), tabs, exit);
  const status = element('span', 'pad-status');
  status.setAttribute('role', 'status');
  const hint = element('span', 'pad-tip');
  const editTipSingle = 'Toque para editar ou arraste para mover';
  const editTipGroup = 'Modo Grupo: arraste 1 botão para mover e alinhar o conjunto inteiro';
  const currentEditTip = () => groupMode ? editTipGroup : editTipSingle;
  let tipTimer;
  const back = button('Desfazer', () => history(undo, redo));
  const forward = button('Refazer', () => history(redo, undo));
  for (const [node, sign] of [[back, '↶'], [forward, '↷']]) {
    node.title = node.textContent;
    node.setAttribute('aria-label', node.title);
    node.dataset.sign = sign;
    node.replaceChildren(element('span', '', node.title));
  }
  const modeSingleBtn = button('1 por 1', () => setGroupMode(false), 'pad-mode-btn');
  const modeGroupBtn = button('🔗 Grupo', () => setGroupMode(true), 'pad-mode-btn');
  modeSingleBtn.title = 'Editar um botão por vez';
  modeGroupBtn.title = 'Selecionar e mover conjuntos (A/B/X/Y, L2+R2, Select+Start…) juntos';
  const modeSwitch = group('pad-mode-switch', modeSingleBtn, modeGroupBtn);
  const test = button('Testar', () => setTesting(!testing));
  const canvas = group('pad-layout-board');
  const viewport = group('pad-preview', canvas);
  const touchPanel = group('pad-touch');
  const inspector = group('pad-inspector');
  const skin = list('Aparência dos botões', next => {
    record();
    current().kind = next;
    refresh();
    save();
  });
  skin.add(new Option('Xbox 360', 'xbox360'));
  skin.add(new Option('DualShock 4', 'ds4'));
  const control = list('Botão para editar', choose);
  const action = list('Enviar comando', choice => {
    record();
    active().action = choice;
    refresh();
    save();
  });
  const show = checkbox('Mostrar', shown => {
    record();
    for (const id of targetIds()) current().items[id].shown = shown;
    refresh();
    save();
  });
  const invert = checkbox('Inverter eixo Y', flip => {
    record();
    for (const id of targetIds()) {
      if (STICKS[id]) current().items[id].flipY = flip;
    }
    save();
  });
  const groupBanner = element('div', 'pad-group-banner');
  groupBanner.hidden = true;
  const alignGroupBtn = button('⊞ Alinhar grupo', () => {
    const grp = padGroupFor(selected);
    if (!grp) return;
    record();
    if (alignPadGroup(current().items, grp, orientation)) {
      for (const id of grp.items) place(id);
      save();
    }
  }, 'pad-align-btn');
  alignGroupBtn.hidden = true;
  const restore = button('Restaurar botão', () => {
    record();
    const defaults = createProfile(current().preset).items;
    for (const id of targetIds()) current().items[id] = defaults[id];
    refresh();
    save();
  });
  const sliders = new Map();
  function slider(key, title, min, max, step = 1) {
    const value = element('output', '');
    const range = element('input', '');
    range.type = 'range';
    range.min = min;
    range.max = max;
    range.step = step;
    range.setAttribute('aria-label', title);
    let changing = false;
    range.oninput = () => {
      if (!changing) record();
      changing = true;
      value.textContent = range.value + '%';
      for (const id of targetIds()) {
        const item = current().items[id];
        if (Object.hasOwn(item, key)) {
          item[key] = range.valueAsNumber;
          place(id);
        }
      }
    };
    range.onchange = () => {
      changing = false;
      save();
    };
    sliders.set(key, { range, value });
    return element('label', 'pad-slider', group('pad-range-title', title, value), range);
  }
  const axes = group('pad-axis-adjust',
    slider('deadzone', 'Zona morta', 0, 45), slider('gain', 'Resposta', 50, 175, 5), invert);
  inspector.append(
    groupBanner,
    group('pad-choice', label('Botão', control), show),
    label('Enviar comando', action),
    slider('scale', 'Tamanho', 60, 180, 5),
    slider('opacity', 'Opacidade', 15, 100, 5),
    axes, alignGroupBtn, restore,
  );
  const readout = element('p', 'pad-readout');
  readout.setAttribute('role', 'status');
  const toolbar = group('pad-tool-row', skin, modeSwitch, group('pad-history', back, forward), test);
  touchPanel.append(group('pad-preview-col', toolbar, viewport, hint), inspector, readout);
  const devicePanel = group('pad-device-panel');
  const devices = bindDevices(devicePanel);
  const useTouch = checkbox('Botões na tela', enabled => {
    record();
    current().touch = enabled;
    save();
  });
  const play = button('Jogar', launch, 'pad-primary');
  play.id = 'pad-play';
  const slot = element('span', 'pad-slot');
  slot.setAttribute('role', 'status');
  const footer = element('footer', 'pad-foot', useTouch, status, slot, play);
  dialog.append(header, touchPanel, devicePanel, footer);
  const profiles = element('dialog', 'pad-profile-dialog');
  profiles.setAttribute('aria-label', 'Opções do perfil');
  const full = button('Tela cheia', () => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else stage.parentElement.requestFullscreen?.().catch(() => {});
  });
  full.hidden = !document.fullscreenEnabled || !stage.parentElement.requestFullscreen;
  const hudBar = group('pad-hud-bar', button('Layout', open), full, button('Sair', close));
  if (mediaButton) hudBar.prepend(mediaButton);
  const hudField = group('pad-hud-field');
  const hud = group('pad-hud', hudBar, hudField);
  hud.hidden = true;
  stage.append(hud, dialog, profiles);

  function active() { return current().items[selected]; }
  function targetIds() {
    if (!groupMode) return [selected];
    const grp = padGroupFor(selected);
    return grp ? grp.items.filter(id => Object.hasOwn(current().items, id)) : [selected];
  }
  function setGroupMode(next) {
    if (testing) return;
    groupMode = Boolean(next);
    modeSingleBtn.setAttribute('aria-pressed', String(!groupMode));
    modeGroupBtn.setAttribute('aria-pressed', String(groupMode));
    if (!testing) hint.textContent = currentEditTip();
    choose(selected);
  }
  modeSingleBtn.setAttribute('aria-pressed', 'true');
  modeGroupBtn.setAttribute('aria-pressed', 'false');
  function save() {
    clearTimeout(tipTimer);
    try {
      localStorage.setItem(PROFILE_STORE, JSON.stringify(store));
      status.textContent = 'Salvo neste aparelho';
      if (mode === 'edit' && !testing && !status.clientWidth) {
        hint.textContent = status.textContent;
        tipTimer = setTimeout(() => { hint.textContent = currentEditTip(); }, 1600);
      }
    } catch {
      status.textContent = 'Só nesta sessão';
      if (!testing) hint.textContent = 'Sem armazenamento • só nesta sessão';
    }
    updateGrant();
  }
  function record() {
    undo.push(JSON.stringify(current()));
    if (undo.length > 36) undo.shift();
    redo.length = 0;
    updateHistory();
  }
  function updateHistory() {
    back.disabled = !undo.length || testing;
    forward.disabled = !redo.length || testing;
  }
  function history(from, to) {
    if (testing || !from.length) return;
    to.push(JSON.stringify(current()));
    store.profiles[store.active] = JSON.parse(from.pop());
    refresh();
    save();
  }
  function activate(id) {
    release();
    store.active = id;
    selected = 'a';
    undo.length = redo.length = 0;
    devices.setProfile(id);
    refresh();
    save();
  }
  function ask(scope) {
    setTesting(false);
    const id = store.active;
    const custom = id.startsWith('custom-');
    const name = element('input', 'pad-input');
    name.maxLength = 26;
    name.placeholder = 'Nome do jogo';
    name.autocomplete = 'off';
    if (scope === 'options' && custom) name.value = current().name;
    const title = scope === 'add' ? 'Copiar perfil' : current().name;
    const form = element('form', 'pad-options-form', element('h2', '', title));
    const dismiss = button('Cancelar', () => profiles.close());
    const available = scope === 'add' || custom;
    if (available) {
      name.required = true;
      name.oninput = () => name.setCustomValidity('');
      const submit = button(scope === 'add' ? 'Criar' : 'Renomear', null, 'pad-primary');
      submit.type = 'submit';
      form.append(label('Nome do perfil', name), submit);
    }
    form.onsubmit = event => {
      event.preventDefault();
      const next = profileName(name.value);
      if (!available || !next || Object.entries(store.profiles).some(([key, item]) =>
        (scope === 'add' || key !== id) && item.name.toLowerCase() === next.toLowerCase())) {
        name.setCustomValidity('Digite um nome diferente.');
        name.reportValidity();
        return;
      }
      const target = scope === 'add' ? 'custom-' + crypto.getRandomValues(new Uint32Array(2)).join('') : id;
      if (target !== id) {
        store.profiles[target] = JSON.parse(JSON.stringify(current()));
        devices.cloneProfile?.(id, target);
      }
      store.profiles[target].name = next;
      profiles.close();
      activate(target);
    };
    function confirmAction(title, apply) {
      form.replaceChildren(element('h2', '', title), group('pad-confirm',
        dismiss, button('Confirmar', () => { profiles.close(); apply(); }, 'pad-primary')));
      dismiss.focus();
    }
    if (scope === 'options') {
      const mirror = button('Espelhar posições', () => {
        record();
        for (const item of Object.values(current().items)) item[orientation].x = 100 - item[orientation].x;
        profiles.close();
        refresh();
        save();
      });
      const reset = button('Restaurar perfil', () => confirmAction('Restaurar toque, teclado e controle?', () => {
        const name = current().name;
        store.profiles[id] = { ...createProfile(current().preset), name };
        devices.resetProfile?.(id);
        activate(id);
      }));
      form.append(mirror, reset);
      if (custom) form.append(button('Excluir perfil', () => confirmAction('Excluir este perfil?', () => {
        delete store.profiles[id];
        devices.removeProfile?.(id);
        activate('full');
      })));
    }
    form.append(dismiss);
    profiles.replaceChildren(form);
    profiles.showModal();
  }

  function choose(id) {
    selected = id;
    const item = active();
    const grp = groupMode ? padGroupFor(id) : null;
    const members = targetIds();
    const isMulti = groupMode && members.length > 1;
    const visibleMembers = members.filter(k => current().items[k]?.shown);
    control.value = id;
    show.querySelector('input').checked = isMulti ? members.some(k => current().items[k].shown) : item.shown;
    axes.hidden = !STICKS[id];
    invert.querySelector('input').checked = Boolean(item.flipY);
    for (const [name, refs] of sliders) {
      if (!Object.hasOwn(item, name)) continue;
      refs.range.value = item[name];
      refs.value.textContent = item[name] + '%';
    }
    const ids = Object.keys(STICKS[id] ? STICKS : ACTIONS);
    action.replaceChildren(...ids.map(target => new Option(menuLabel(target), target)));
    action.value = item.action;
    action.disabled = isMulti;
    groupBanner.hidden = !isMulti;
    if (isMulti && grp) {
      const tag = grp.mode === 'mirror' ? 'Simétrico' : 'Conjunto';
      groupBanner.textContent = `🔗 ${padGroupLabel(grp, current().kind)} · ${tag}`;
    }
    alignGroupBtn.hidden = !(isMulti && visibleMembers.length >= 2);
    restore.textContent = isMulti ? 'Restaurar grupo' : 'Restaurar botão';
    const memberSet = new Set(members);
    for (const [key, node] of keys) {
      const editingNow = !testing && mode === 'edit';
      node.button.classList.toggle('is-chosen', editingNow && selected === key);
      node.button.classList.toggle('is-group-member', editingNow && isMulti && memberSet.has(key) && selected !== key);
    }
  }
  function labels() {
    return current().kind === 'ds4' ? 'ps2' : current().preset === 'gba' ? 'gba' : 'full';
  }
  function menuLabel(id) {
    if (id === 'ls' || id === 'rs') return id === 'ls' ? 'Analógico E' : 'Analógico D';
    return controlName(labels(), id);
  }
  function refresh() {
    release();
    updateHistory();
    profile.replaceChildren(...Object.entries(store.profiles).map(([id, p]) => new Option(p.name, id)));
    profile.value = store.active;
    add.disabled = Object.keys(store.profiles).length >= Object.keys(PRESETS).length + 12;
    skin.value = current().kind;
    devices.setKind?.(skin.value);
    useTouch.querySelector('input').checked = current().touch;
    control.replaceChildren(...Object.entries(current().items).map(([id, item]) =>
      new Option(menuLabel(id) + (item.shown ? '' : ' · oculto'), id)));
    buildBoard();
    choose(selected);
    updateGrant();
  }
  function updateGrant() {
    const empty = current().touch && !Object.values(current().items).some(item => item.shown);
    play.disabled = !grant || empty;
    slot.textContent = !grant ? 'Aguarde o host liberar o controle' : empty ? 'Mostre pelo menos um botão'
      : 'Slot ' + grant.slot + (grant.role ? ' · ' + grant.role : '');
  }
  function setTesting(next) {
    release();
    clearTimeout(tipTimer);
    testing = next;
    test.textContent = testing ? 'Voltar' : 'Testar';
    test.setAttribute('aria-pressed', String(testing));
    touchPanel.classList.toggle('is-testing', testing);
    header.hidden = footer.hidden = testing;
    readout.hidden = !testing;
    inspector.hidden = testing;
    readout.textContent = 'Toque nos botões para testar aqui.';
    hint.textContent = testing ? 'Teste local · comandos pausados' : currentEditTip();
    modeSingleBtn.disabled = testing;
    modeGroupBtn.disabled = testing;
    updateHistory();
    choose(selected);
  }

  function buildBoard() {
    canvas.replaceChildren();
    keys.clear();
    for (const [id, item] of Object.entries(current().items)) {
      const node = element('button', 'pad-key');
      node.type = 'button';
      node.dataset.padKey = id;
      node.dataset.action = item.action;
      node.hidden = !item.shown;
      const name = controlName(labels(), item.action);
      node.setAttribute('aria-label', name);
      const { face, cap } = renderArt(item.action, current().kind);
      node.append(face);
      node.onpointerdown = event => begin(event, id);
      node.onpointermove = move;
      node.onpointerup = end;
      node.onpointercancel = end;
      node.onlostpointercapture = end;
      node.oncontextmenu = event => event.preventDefault();
      node.onkeydown = event => nudge(event, id);
      node.onclick = event => {
        if (!event.detail && mode === 'edit' && !testing) choose(id);
      };
      keys.set(id, { button: node, cap });
      canvas.append(node);
    }
    fit();
  }

  function nudge(event, id) {
    if (mode !== 'edit' || testing || !event.key.startsWith('Arrow')) return;
    event.preventDefault();
    choose(id);
    record();
    const sign = event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? -1 : 1;
    const step = sign * (event.shiftKey ? 5 : 1);
    const isY = ['ArrowUp', 'ArrowDown'].includes(event.key);
    const members = targetIds().filter(k => current().items[k]?.shown || k === id);
    const grp = groupMode ? padGroupFor(id) : null;
    const startPositions = {};
    for (const k of members) startPositions[k] = { ...current().items[k][orientation] };
    const nextPositions = applyPadGroupDrag(startPositions, id, isY ? 0 : step, isY ? step : 0, grp?.mode || 'translate');
    for (const [k, pos] of Object.entries(nextPositions)) {
      current().items[k][orientation] = pos;
      place(k);
    }
    save();
  }
  function place(id) {
    const ref = keys.get(id);
    const box = controlBox(id, current().items[id], orientation, canvas.clientWidth, canvas.clientHeight);
    ref.box = box;
    const item = current().items[id];
    Object.assign(ref.button.style, {
      width: box.w + 'px', height: box.h + 'px', left: box.x + 'px', top: box.y + 'px',
    });
    ref.button.style.setProperty('--pad-alpha', item.opacity / 100);
  }
  function fit() {
    if (mode === 'off') return;
    const parent = canvas.parentElement;
    if (!parent?.clientHeight || !parent.clientWidth) return;
    const desired = window.matchMedia('(max-aspect-ratio: 111/100)').matches ? 'tall' : 'wide';
    if (orientation !== desired) release();
    orientation = desired;
    const ratio = orientation === 'tall' ? Math.max(.79, window.innerWidth / (.54 * window.innerHeight))
      : window.innerWidth / Math.max(100, window.innerHeight - 50);
    const width = mode === 'play' ? parent.clientWidth : Math.min(parent.clientWidth, parent.clientHeight * ratio);
    const height = mode === 'play' ? parent.clientHeight : width / ratio;
    canvas.style.width = width + 'px';
    canvas.style.height = height + 'px';
    for (const key of keys.keys()) place(key);
  }
  const sender = touchSender(onState);
  function begin(event, id) {
    if (event.button !== 0 || mode === 'off' || !event.isTrusted) return;
    event.preventDefault();
    const ref = keys.get(id);
    ref.button.setPointerCapture(event.pointerId);
    if (mode === 'edit' && !testing) {
      if (drag) return;
      choose(id);
      const members = targetIds().filter(k => current().items[k]?.shown || k === id);
      const grp = groupMode ? padGroupFor(id) : null;
      const startPositions = {};
      for (const k of members) startPositions[k] = { ...current().items[k][orientation] };
      drag = {
        id,
        pointerId: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        box: ref.box,
        startPositions,
        groupMoveMode: grp?.mode || 'translate',
        moved: false,
      };
      return;
    }
    if (mode === 'play' && (!grant || !current().touch)) return;
    const rect = ref.button.getBoundingClientRect();
    touches.set(event.pointerId, { id, action: current().items[id].action, rect });
    ref.button.classList.add('is-pressed');
    if (STICKS[id]) move(event, true);
    else {
      ref.cap.setPressed?.(true);
      send();
    }
  }
  function move(event, initial = false) {
    const id = event.pointerId;
    if (drag?.pointerId === id) {
      const dx = event.clientX - drag.x;
      const dy = event.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) < 3) return;
      if (!drag.moved) record();
      drag.moved = true;
      const dxPct = 100 * dx / Math.max(1, canvas.clientWidth);
      const dyPct = 100 * dy / Math.max(1, canvas.clientHeight);
      const nextPositions = applyPadGroupDrag(drag.startPositions, drag.id, dxPct, dyPct, drag.groupMoveMode);
      for (const [k, pos] of Object.entries(nextPositions)) {
        current().items[k][orientation] = pos;
        place(k);
      }
      return;
    }
    const touch = touches.get(id);
    if (!touch || !STICKS[touch.id]) return;
    const { rect } = touch;
    Object.assign(touch, stickMotion(current().items[touch.id],
      (event.clientX - rect.left - rect.width / 2) / (.38 * rect.width),
      (event.clientY - rect.top - rect.height / 2) / (.38 * rect.height)));
    send(!initial);
  }
  function send(motion = false) {
    const state = touchesToState(touches.values());
    if (mode === 'play' && grant) sender.push(state, motion);
    if (testing) {
      const summary = [...touches.values()].map(({ action, x, y }) => {
        if (action === 'dpad') return 'Direcional ' + (y > .26 ? '↑' : y < -.26 ? '↓' : '') +
          (x > .26 ? '→' : x < -.26 ? '←' : '');
        if (STICKS[action]) return controlName(labels(), action) + ' ' + Math.round(Math.hypot(x, y) * 100) + '%';
        return controlName(labels(), action);
      });
      readout.textContent = summary.length ? summary.join(' + ') : 'Todos os botões soltos';
    }
    for (const [id, { cap }] of keys) {
      if (!STICKS[id]) continue;
      const target = current().items[id].action;
      if (target === 'dpad') {
        cap.setDpad?.({ up: !!(state.buttons & 1), down: !!(state.buttons & 2),
          left: !!(state.buttons & 4), right: !!(state.buttons & 8) });
      } else {
        const x = state[target[0] + 'x'] / 32767;
        const y = state[target[0] + 'y'] / 32767;
        cap.style.transform = 'translate(' + (x * 33) + '%, ' + (-y * 33) + '%)';
      }
    }
  }
  function end(event) {
    if (drag?.pointerId === event.pointerId) {
      if (drag.moved) save();
      drag = null;
    }
    const touch = touches.get(event.pointerId);
    if (!touch) return;
    touches.delete(event.pointerId);
    if (![...touches.values()].some(item => item.id === touch.id)) {
      const ref = keys.get(touch.id);
      ref.button.classList.remove('is-pressed');
      ref.cap.setPressed?.(false);
    }
    send();
  }
  function release() {
    if (drag?.moved) save();
    drag = null;
    if (!touches.size && mode !== 'play') return;
    touches.clear();
    for (const { button, cap } of keys.values()) {
      button.classList.remove('is-pressed');
      cap.setPressed?.(false);
    }
    send();
  }
  function panel(devicesVisible) {
    setTesting(false);
    tabTouch.setAttribute('aria-pressed', String(!devicesVisible));
    tabDevices.setAttribute('aria-pressed', String(devicesVisible));
    devicePanel.hidden = !devicesVisible;
    touchPanel.hidden = devicesVisible;
    devices.setActive(devicesVisible);
    if (!devicesVisible) fit();
  }
  function changeMode(next) {
    release();
    sender.reset();
    mode = next;
    hud.hidden = next !== 'play';
    stage.classList.toggle('pad-playing', next === 'play');
    document.body.classList.toggle('pad-playing', next === 'play');
    stage.classList.toggle('pad-has-touch', next === 'play' && current().touch);
    if (profiles.open) profiles.close();
    if (next !== 'edit') {
      if (dialog.open) dialog.close();
      devices.setActive(false);
    }
    onMode(next);
  }
  function open() {
    changeMode('edit');
    viewport.append(canvas);
    if (!dialog.open) dialog.showModal();
    panel(false);
    refresh();
  }
  function launch() {
    if (!grant || mode !== 'edit' || play.disabled) return;
    setTesting(false);
    changeMode('play');
    hudField.append(canvas);
    hudField.hidden = !current().touch;
    full.textContent = document.fullscreenElement ? 'Reduzir' : 'Tela cheia';
    choose(selected);
    fit();
    document.activeElement?.blur?.();
  }
  function close() {
    if (mode !== 'off') changeMode('off');
  }
  const observer = new ResizeObserver(fit);
  observer.observe(viewport);
  observer.observe(hudField);
  listen(window, 'blur', release);
  listen(document, 'visibilitychange', release);
  listen(window, 'pagehide', close);
  listen(window, 'resize', () => { release(); fit(); });
  listen(document, 'fullscreenchange', () => {
    release();
    full.textContent = document.fullscreenElement ? 'Reduzir' : 'Tela cheia';
    fit();
  });
  listen(window, 'keydown', event => {
    if (event.key === 'Escape' && mode === 'play' && !hud.inert) {
      event.preventDefault();
      open();
    }
  });
  dialog.oncancel = event => { event.preventDefault(); testing ? setTesting(false) : close(); };
  devices.setProfile(store.active);
  devices.setKind?.(current().kind);
  return {
    open,
    showDevices() { open(); panel(true); },
    close,
    setMediaPaused(paused) {
      if (paused) {
        release();
        sender.reset();
      }
      hud.inert = paused;
      stage.classList.toggle('pad-media-paused', paused);
    },
    setGrant(next) {
      if (!Number.isInteger(next?.slot) || next.slot < 1 || next.slot > 4) next = null;
      if (mode === 'play' && (!next || ['slot', 'role', 'peerId', 'epoch', 'kind'].some(key => grant?.[key] !== next[key]))) close();
      grant = next;
      updateGrant();
    },
    destroy() {
      close();
      clearTimeout(tipTimer);
      listeners.abort();
      observer.disconnect();
      devices.destroy();
      hud.remove();
      dialog.remove();
      profiles.remove();
    },
  };
}
