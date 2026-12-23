import { statesEqual } from './pad-mapping.js?v=195';
import {
  padArt, PAD_LABEL_THEMES, PAD_LABEL_THEME_META,
  normalizeLabelTheme, resolveLabelTheme, themeButtonLabel,
} from './pad-art.js?v=195';
import {
  ACTIONS, STICKS, PRESETS, PRESET_GALLERY, PROFILE_STORE, GHOST_SECONDARY_IDS,
  CONSOLE_LABELS, createProfile, loadProfiles, controlBox, controlName, faceLabel, profileName,
  clamp, stickMotion, touchesToState, mirrorTouchLayout, resolveFnAction,
  padGroupFor, padGroupLabel, applyPadGroupDrag, alignPadGroup,
} from './pad-layout.js?v=195';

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
function renderArt(action, kind, labelTheme = 'auto', custom) {
  if (action === 'fn') {
    const badge = element('span', 'pad-fn-badge',
      element('span', 'pad-fn-key', 'FN'),
      element('span', 'pad-fn-mode', '2ª'));
    badge.setPressed = value => badge.classList.toggle('is-pressed', Boolean(value));
    const face = group('pad-face pad-fn-face', badge);
    face.setAttribute('aria-hidden', 'true');
    return { face, cap: badge };
  }
  const directional = action.startsWith('ls_') || action.startsWith('rs_');
  const resolvedTheme = resolveLabelTheme(labelTheme, kind);
  const caption = custom?.[action];
  const cap = padArt(directional ? action.slice(0, 2) : action, kind, labelTheme, caption);
  const face = group('pad-face', cap);
  if (action === 'ls' || action === 'rs') {
    face.classList.add('pad-stick');
    face.prepend(padArt(action + '_base', kind, labelTheme));
  } else if (directional || ['back', 'start', 'l3', 'r3'].includes(action)) {
    const themed = themeButtonLabel(resolvedTheme, action, kind);
    const name = caption || themed || (action === 'back' && resolvedTheme === 'ps' ? 'Share'
      : action === 'start' && resolvedTheme === 'ps' ? 'Options'
      : faceLabel(resolvedTheme === 'ps' ? 'ps2' : 'full', action, labelTheme, kind));
    face.classList.add('pad-captioned');
    face.append(element('span', 'pad-caption', name));
  }
  face.setAttribute('aria-hidden', 'true');
  return { face, cap };
}

export function createPadEditor({ stage, onState, onMode, bindDevices, mediaButton, onMotion }) {
  let stored;
  try { stored = JSON.parse(localStorage.getItem(PROFILE_STORE)); } catch {}
  const store = loadProfiles(stored);
  const current = () => store.profiles[store.active];
  let mode = 'off';
  let testing = false;
  let groupMode = false;
  let seeThrough = false;
  let galleryOpen = false;
  let autoWalkLocked = false;
  let fnHeld = false;
  let fnLocked = false;
  let lastFnTapAt = 0;
  let ghostTimer = null;
  let grant = null;
  let drag = null;
  let selected = 'a';
  let orientation;
  const GHOST_SET = new Set(GHOST_SECONDARY_IDS);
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
  const galleryBtn = button('⊞ Layouts', () => setGalleryOpen(!galleryOpen), 'pad-gallery-btn');
  galleryBtn.title = 'Galeria de layouts prontos por gênero';
  galleryBtn.setAttribute('aria-pressed', 'false');
  const leftyBtn = button('⇄ Canhoto', () => {
    if (testing) return;
    record();
    store.profiles[store.active] = mirrorTouchLayout(current());
    refresh();
    save();
    clearTimeout(tipTimer);
    hint.textContent = 'Layout invertido para canhotos (A/B/X/Y preservado)';
    tipTimer = setTimeout(() => { if (!testing) hint.textContent = currentEditTip(); }, 2000);
  }, 'pad-lefty-btn');
  leftyBtn.title = 'Inverter layout para canhotos em 1 toque (mantendo A/B/X/Y corretos)';
  const seeThroughBtn = button('👁 Ver Jogo', () => setSeeThrough(!seeThrough), 'pad-seethrough-btn');
  seeThroughBtn.title = 'Deixar fundo do editor transparente para enxergar o jogo atrás';
  seeThroughBtn.setAttribute('aria-pressed', 'false');
  const test = button('Testar', () => setTesting(!testing));
  const presetGallery = group('pad-preset-gallery');
  presetGallery.hidden = true;
  const galleryCards = new Map();
  for (const meta of PRESET_GALLERY) {
    const card = element('button', 'pad-preset-card',
      element('span', 'pad-preset-ico', meta.icon),
      element('span', 'pad-preset-name', meta.label),
      element('span', 'pad-preset-hint', meta.hint));
    card.type = 'button';
    card.dataset.presetId = meta.id;
    card.onclick = () => applyGalleryPreset(meta.id);
    galleryCards.set(meta.id, card);
    presetGallery.append(card);
  }
  const autoWalkPill = element('button', 'pad-autowalk-pill', '🔒 Andar');
  autoWalkPill.type = 'button';
  autoWalkPill.hidden = true;
  autoWalkPill.setAttribute('aria-label', 'Travar andar sozinho');
  autoWalkPill.onpointerdown = event => {
    event.preventDefault();
    event.stopPropagation();
    if (mode !== 'play' && !testing) return;
    autoWalkLocked = !autoWalkLocked;
    updateAutoWalkUi();
    send();
  };
  const canvas = group('pad-layout-board');
  const viewport = group('pad-preview', canvas);
  const touchPanel = group('pad-touch');
  const inspector = group('pad-inspector');
  const skin = list('Aparência dos botões', next => {
    record();
    current().kind = next;
    // Mantém grant.kind intacto (slot ViGEmBus do Host nunca muda); ajusta tema visual se necessário.
    if (grant?.kind && grant.kind !== next && normalizeLabelTheme(current().labelTheme) === 'auto') {
      current().labelTheme = next === 'ds4' ? 'ps' : 'xbox';
    }
    refresh();
    save();
  });
  skin.add(new Option('Xbox 360', 'xbox360'));
  skin.add(new Option('DualShock 4', 'ds4'));
  const themeBar = group('pad-theme-bar');
  const themeLabelEl = element('span', 'pad-theme-label', 'Tema dos Botões:');
  const themePills = group('pad-theme-pills');
  themePills.setAttribute('role', 'group');
  themePills.setAttribute('aria-label', 'Tema dos rótulos dos botões');
  const themePillBtns = new Map();
  for (const meta of PAD_LABEL_THEME_META) {
    const pill = element('button', 'pad-theme-pill', meta.label);
    pill.type = 'button';
    pill.dataset.labelTheme = meta.id;
    pill.title = meta.title;
    pill.setAttribute('aria-pressed', 'false');
    pill.onclick = () => setLabelTheme(meta.id, { recordHistory: true });
    themePillBtns.set(meta.id, pill);
    themePills.append(pill);
  }
  themeBar.append(themeLabelEl, themePills);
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
  const invertX = checkbox('Inv. X', flip => {
    record();
    for (const id of targetIds()) {
      if (STICKS[id]) current().items[id].flipX = flip;
    }
    save();
  });
  const invert = checkbox('Inv. Y', flip => {
    record();
    for (const id of targetIds()) {
      if (STICKS[id]) current().items[id].flipY = flip;
    }
    save();
  });
  const flipRow = group('pad-flip-row', invertX, invert);
  const fnHint = element('p', 'pad-fn-hint', '2ª camada (FN): A→R3 · B→L3 · X→Select · Y→Start · L1→L2 · R1→R2');
  fnHint.hidden = true;
  const floatingToggle = checkbox('Stick Flutuante', enabled => {
    record();
    current().floatingLeftStick = enabled;
    save();
  });
  const autoWalkToggle = checkbox('Trava Andar', enabled => {
    record();
    current().autoWalkEnabled = enabled;
    if (!enabled) autoWalkLocked = false;
    save();
  });
  const ghostToggle = checkbox('👻 Fantasma', enabled => {
    record();
    current().ghostFade = enabled;
    save();
  });
  const fnLayerToggle = checkbox('Camada FN', enabled => {
    record();
    if (current().items.fn) current().items.fn.shown = enabled;
    if (enabled) selected = 'fn';
    refresh();
    save();
  });
  const profileExtras = group('pad-profile-extras',
    element('span', 'pad-label', 'Extras de jogabilidade'),
    floatingToggle, autoWalkToggle, ghostToggle, fnLayerToggle);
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
    slider('deadzone', 'Zona morta', 0, 45), slider('gain', 'Resposta', 50, 175, 5), flipRow);
  inspector.append(
    groupBanner,
    group('pad-choice', label('Botão', control), show),
    label('Enviar comando', action),
    fnHint,
    slider('scale', 'Tamanho', 60, 180, 5),
    slider('opacity', 'Opacidade', 15, 100, 5),
    axes, alignGroupBtn, restore, profileExtras,
  );
  const readout = element('p', 'pad-readout');
  readout.setAttribute('role', 'status');
  const toolbar = group('pad-tool-row',
    skin, modeSwitch, galleryBtn, leftyBtn, seeThroughBtn, group('pad-history', back, forward), test);
  touchPanel.append(group('pad-preview-col', toolbar, themeBar, presetGallery, viewport, hint), inspector, readout);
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
    else stage.parentElement?.requestFullscreen?.().catch(() => {});
  });
  full.hidden = !document.fullscreenEnabled || !stage.parentElement?.requestFullscreen;
  const hudThemeBtn = button('🎨 Auto', () => {
    const idx = PAD_LABEL_THEMES.indexOf(activeLabelTheme());
    const next = PAD_LABEL_THEMES[(idx + 1) % PAD_LABEL_THEMES.length];
    setLabelTheme(next);
  }, 'pad-hud-theme-btn');
  hudThemeBtn.title = 'Trocar tema visual dos botões (Auto / Xbox / PS / Nintendo / Pixel) sem desconectar o controle';
  const hudBar = group('pad-hud-bar', button('Layout', open), hudThemeBtn, full, button('Sair', close));
  if (onMotion) {
    const gyro = button('Giro', onMotion);
    gyro.id = 'pad-motion';
    gyro.title = 'Ligar ou desligar o giroscópio com o controle autorizado';
    hudBar.prepend(gyro);
  }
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
  function setSeeThrough(next) {
    seeThrough = Boolean(next);
    dialog.classList.toggle('is-see-through', seeThrough);
    seeThroughBtn.setAttribute('aria-pressed', String(seeThrough));
  }
  function setGalleryOpen(next) {
    galleryOpen = Boolean(next && !testing);
    presetGallery.hidden = !galleryOpen;
    galleryBtn.setAttribute('aria-pressed', String(galleryOpen));
    fit();
  }
  function applyGalleryPreset(presetId) {
    if (!Object.hasOwn(PRESETS, presetId)) return;
    setGalleryOpen(false);
    if (!store.active.startsWith('custom-')) {
      activate(presetId);
      return;
    }
    record();
    const tpl = createProfile(presetId);
    current().preset = presetId;
    current().kind = tpl.kind;
    current().items = tpl.items;
    refresh();
    save();
  }
  function isFnActive() {
    return fnHeld || fnLocked;
  }
  function syncFnVisuals() {
    const activeFn = isFnActive();
    canvas.classList.toggle('is-fn-active', activeFn);
    const fnRef = keys.get('fn');
    if (fnRef) {
      fnRef.button.classList.toggle('is-fn-active', activeFn);
      fnRef.button.classList.toggle('is-fn-locked', fnLocked);
      const modeTag = fnRef.button.querySelector('.pad-fn-mode');
      if (modeTag) modeTag.textContent = fnLocked ? 'LOCK' : '2ª';
    }
    const fnMap = current().fnMap || {};
    for (const [id, ref] of keys) {
      if (id === 'fn' || STICKS[id]) continue;
      const baseAction = current().items[id]?.action;
      const resolved = resolveFnAction(baseAction, fnMap);
      const mapped = resolved !== baseAction;
      ref.button.classList.toggle('is-fn-mapped', activeFn && mapped);
      if (ref.fnSub) {
        ref.fnSub.hidden = !(activeFn && mapped);
        if (mapped) ref.fnSub.textContent = faceLabel(labels(), resolved, activeLabelTheme(), effectiveGrantKind());
      }
    }
  }
  function positionAutoWalkPill(box) {
    if (!box) return;
    const x = clamp(box.x, 56, Math.max(56, canvas.clientWidth - 56));
    const y = Math.max(24, box.y - box.h / 2 - 26);
    autoWalkPill.style.left = x + 'px';
    autoWalkPill.style.top = y + 'px';
  }
  function updateAutoWalkUi(showCandidate = false, armed = false, refBox = null) {
    const allowed = (mode === 'play' || testing) && current().autoWalkEnabled && current().items.ls?.shown;
    if (!allowed) {
      autoWalkLocked = false;
      autoWalkPill.hidden = true;
      autoWalkPill.classList.remove('is-locked', 'is-armed');
      return;
    }
    const visible = autoWalkLocked || showCandidate;
    autoWalkPill.hidden = !visible;
    autoWalkPill.classList.toggle('is-locked', autoWalkLocked);
    autoWalkPill.classList.toggle('is-armed', !autoWalkLocked && armed);
    autoWalkPill.textContent = autoWalkLocked ? '🔒 Andando' : armed ? '🔒 Solte p/ travar' : '🔒 Andar';
    if (visible) positionAutoWalkPill(refBox || keys.get('ls')?.box);
  }
  function clearGhostFade() {
    clearTimeout(ghostTimer);
    ghostTimer = null;
    hud.classList.remove('is-ghost-idle');
  }
  function scheduleGhostFade() {
    clearTimeout(ghostTimer);
    ghostTimer = null;
    if (mode !== 'play' || !current().ghostFade) {
      hud.classList.remove('is-ghost-idle');
      return;
    }
    hud.classList.remove('is-ghost-idle');
    ghostTimer = setTimeout(() => {
      if (mode === 'play' && current().ghostFade) {
        hud.classList.add('is-ghost-idle');
      }
    }, 3500);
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
      const quickTheme = list('Tema dos botões', next => {
        setLabelTheme(next, { recordHistory: true });
      });
      for (const meta of PAD_LABEL_THEME_META) {
        quickTheme.add(new Option(`${meta.label} — ${meta.title}`, meta.id));
      }
      quickTheme.value = activeLabelTheme();
      const mirror = button('⇄ Espelhar (Canhoto)', () => {
        record();
        store.profiles[store.active] = mirrorTouchLayout(current());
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
      form.append(label('Tema dos Botões', quickTheme), mirror, reset);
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
    invertX.querySelector('input').checked = Boolean(item.flipX);
    invert.querySelector('input').checked = Boolean(item.flipY);
    for (const [name, refs] of sliders) {
      if (!Object.hasOwn(item, name)) continue;
      refs.range.value = item[name];
      refs.value.textContent = item[name] + '%';
    }
    if (id === 'fn') {
      action.replaceChildren(new Option('Camada FN (2ª página)', 'fn'));
      action.value = 'fn';
      action.disabled = true;
      fnHint.hidden = false;
    } else {
      const ids = Object.keys(STICKS[id] ? STICKS : ACTIONS);
      action.replaceChildren(...ids.map(target => new Option(menuLabel(target), target)));
      action.value = item.action;
      action.disabled = isMulti;
      fnHint.hidden = true;
    }
    groupBanner.hidden = !isMulti;
    if (isMulti && grp) {
      const tag = grp.mode === 'mirror' ? 'Simétrico' : 'Conjunto';
      groupBanner.textContent = `🔗 ${padGroupLabel(grp, effectiveGrantKind(), activeLabelTheme())} · ${tag}`;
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
  function activeLabelTheme() {
    return normalizeLabelTheme(current().labelTheme);
  }
  function effectiveGrantKind() {
    return grant?.kind === 'ds4' || grant?.kind === 'xbox360' ? grant.kind : current().kind;
  }
  function syncThemeControls() {
    const theme = activeLabelTheme();
    for (const [id, pill] of themePillBtns) {
      pill.setAttribute('aria-pressed', String(id === theme));
    }
    const meta = PAD_LABEL_THEME_META.find(m => m.id === theme) || PAD_LABEL_THEME_META[0];
    hudThemeBtn.textContent = '🎨 ' + meta.shortLabel;
  }
  function setLabelTheme(nextTheme, { recordHistory = false } = {}) {
    const next = normalizeLabelTheme(nextTheme);
    if (recordHistory && mode === 'edit' && !testing) record();
    current().labelTheme = next;
    syncThemeControls();
    buildBoard();
    if (mode === 'edit') {
      control.replaceChildren(...Object.entries(current().items).map(([id, item]) =>
        new Option(menuLabel(id) + (item.shown ? '' : ' · oculto'), id)));
      choose(selected);
    } else if (mode === 'play') {
      syncFloatZone();
      fit();
    }
    save();
    return next;
  }
  function labels() {
    if (activeLabelTheme()==='auto' && Object.hasOwn(CONSOLE_LABELS,current().preset)) return current().preset;
    const resolved = resolveLabelTheme(activeLabelTheme(), effectiveGrantKind());
    if (resolved === 'ps') return 'ps2';
    return current().preset === 'gba' && activeLabelTheme() === 'auto' ? 'gba' : 'full';
  }
  function menuLabel(id) {
    if (id === 'ls' || id === 'rs') return id === 'ls' ? 'Analógico E' : 'Analógico D';
    return controlName(labels(), id, activeLabelTheme(), effectiveGrantKind());
  }
  function refresh() {
    release();
    updateHistory();
    profile.replaceChildren(...Object.entries(store.profiles).map(([id, p]) => new Option(p.name, id)));
    profile.value = store.active;
    add.disabled = Object.keys(store.profiles).length >= Object.keys(PRESETS).length + 12;
    // The theme pills also offer Xbox and PlayStation. Keep the automatic
    // console drawing unambiguous on the compact mobile toolbar.
    skin.hidden = Object.hasOwn(CONSOLE_LABELS,current().preset);
    skin.value = current().kind;
    devices.setKind?.(skin.value);
    syncThemeControls();
    useTouch.querySelector('input').checked = current().touch;
    floatingToggle.querySelector('input').checked = Boolean(current().floatingLeftStick);
    autoWalkToggle.querySelector('input').checked = current().autoWalkEnabled !== false;
    ghostToggle.querySelector('input').checked = Boolean(current().ghostFade);
    fnLayerToggle.querySelector('input').checked = Boolean(current().items.fn?.shown);
    for (const [pid, card] of galleryCards) {
      card.setAttribute('aria-pressed', String(current().preset === pid));
    }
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
    if (testing) setGalleryOpen(false);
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
    galleryBtn.disabled = testing;
    leftyBtn.disabled = testing;
    syncFloatZone();
    updateAutoWalkUi(false, false);
    updateHistory();
    choose(selected);
  }

  function buildBoard() {
    canvas.replaceChildren();
    keys.clear();
    const theme = activeLabelTheme();
    const baseKind = effectiveGrantKind();
    const custom = theme==='auto' && CONSOLE_LABELS[current().preset];
    const resolvedTheme = custom?'nintendo':resolveLabelTheme(theme, baseKind);
    for (const [id, item] of Object.entries(current().items)) {
      const node = element('button', 'pad-key');
      node.type = 'button';
      node.dataset.padKey = id;
      node.dataset.action = item.action;
      node.dataset.labelTheme = resolvedTheme;
      if (GHOST_SET.has(id)) node.classList.add('is-ghost-secondary');
      if (id === 'fn') node.classList.add('pad-key-fn');
      node.hidden = !item.shown;
      const name = controlName(labels(), item.action, theme, baseKind);
      node.setAttribute('aria-label', name);
      const { face, cap } = renderArt(item.action, baseKind, custom?'nintendo':theme, custom);
      if(custom && item.action==='rs' && current().preset==='gc') {
        face.classList.add('pad-captioned');
        face.append(element('span','pad-caption','C'));
      }
      node.append(face);
      let fnSub = null;
      if (id !== 'fn' && !STICKS[id]) {
        fnSub = element('span', 'pad-fn-sub');
        fnSub.hidden = true;
        node.append(fnSub);
      }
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
      keys.set(id, { button: node, cap, fnSub });
      canvas.append(node);
    }
    canvas.append(autoWalkPill);
    syncFnVisuals();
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
  const floatZone = element('div', 'pad-float-zone');
  floatZone.setAttribute('aria-hidden', 'true');
  floatZone.onpointerdown = event => {
    if (event.button !== 0 || !event.isTrusted) return;
    if ((mode !== 'play' || !grant || !current().touch) && !testing) return;
    if (!current().floatingLeftStick || !current().items.ls?.shown) return;
    if ([...touches.values()].some(item => item.id === 'ls')) return;
    const lsRef = keys.get('ls');
    if (!lsRef?.box) return;
    event.preventDefault();
    const cRect = canvas.getBoundingClientRect();
    const fx = clamp(event.clientX - cRect.left, lsRef.box.w / 2, cRect.width - lsRef.box.w / 2);
    const fy = clamp(event.clientY - cRect.top, lsRef.box.h / 2, cRect.height - lsRef.box.h / 2);
    lsRef.button.style.left = fx + 'px';
    lsRef.button.style.top = fy + 'px';
    lsRef.button.classList.add('is-floating-active');
    lsRef.floatBox = { x: fx, y: fy, w: lsRef.box.w, h: lsRef.box.h };
    begin(event, 'ls', true);
  };
  function syncFloatZone() {
    const activeFloat = (mode === 'play' || testing) && Boolean(current().floatingLeftStick) && Boolean(current().items.ls?.shown);
    floatZone.hidden = !activeFloat;
    if (!canvas.contains(floatZone)) canvas.prepend(floatZone);
  }
  function begin(event, id, floating = false) {
    if (event.button !== 0 || mode === 'off' || !event.isTrusted) return;
    event.preventDefault();
    const ref = keys.get(id);
    if (!ref) return;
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
    if (mode === 'play' && GHOST_SET.has(id)) scheduleGhostFade();

    // Tecla FN: segurar ativa 2ª camada; duplo-toque trava/destrava 2ª camada.
    if (id === 'fn') {
      const now = performance.now();
      if (now - lastFnTapAt < 320) {
        fnLocked = !fnLocked;
        lastFnTapAt = 0;
      } else {
        lastFnTapAt = now;
      }
      fnHeld = true;
      touches.set(event.pointerId, { id, action: 'fn', rect: ref.button.getBoundingClientRect() });
      ref.button.classList.add('is-pressed');
      ref.cap.setPressed?.(true);
      syncFnVisuals();
      send();
      return;
    }

    // Tocar no analógico esquerdo destrava Auto-Walk imediatamente.
    if (id === 'ls' && autoWalkLocked) {
      autoWalkLocked = false;
      updateAutoWalkUi(false, false);
    }

    const rect = ref.button.getBoundingClientRect();
    const baseAction = current().items[id].action;
    const resolvedAction = isFnActive() && !STICKS[id] ? resolveFnAction(baseAction, current().fnMap) : baseAction;
    touches.set(event.pointerId, { id, action: resolvedAction, rect, floating, autoWalkArmed: false });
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
    const nx = (event.clientX - rect.left - rect.width / 2) / (.38 * rect.width);
    const ny = (event.clientY - rect.top - rect.height / 2) / (.38 * rect.height);
    Object.assign(touch, stickMotion(current().items[touch.id], nx, ny));

    // Trava "Andar Sozinho" (Auto-Walk) ao empurrar o analógico esquerdo para cima (ny < -0.78).
    if (touch.id === 'ls' && current().autoWalkEnabled && (mode === 'play' || testing)) {
      const showCandidate = ny < -0.78;
      let armed = false;
      if (showCandidate) {
        const refBox = touch.floating ? keys.get('ls')?.floatBox : keys.get('ls')?.box;
        updateAutoWalkUi(true, false, refBox);
        const pillRect = autoWalkPill.getBoundingClientRect();
        const overPill = pillRect.width > 0 &&
          event.clientX >= pillRect.left - 18 && event.clientX <= pillRect.right + 18 &&
          event.clientY >= pillRect.top - 18 && event.clientY <= pillRect.bottom + 14;
        armed = ny < -1.25 || overPill;
        touch.autoWalkArmed = armed;
        updateAutoWalkUi(true, armed, refBox);
      } else {
        touch.autoWalkArmed = false;
        updateAutoWalkUi(false, false);
      }
    }

    send(!initial);
  }
  function send(motion = false) {
    const activeTouches = [...touches.values()];
    if (autoWalkLocked && current().autoWalkEnabled && current().items.ls?.shown &&
        !activeTouches.some(item => item.id === 'ls')) {
      const vec = stickMotion(current().items.ls, 0, -1);
      activeTouches.push({ id: 'ls', action: current().items.ls.action, x: vec.x, y: vec.y });
    }
    const state = touchesToState(activeTouches);
    if (mode === 'play' && grant) sender.push(state, motion);
    if (testing) {
      const summary = activeTouches
        .filter(({ action }) => action !== 'fn')
        .map(({ action, x, y }) => {
          if (action === 'dpad') return 'Direcional ' + (y > .26 ? '↑' : y < -.26 ? '↓' : '') +
            (x > .26 ? '→' : x < -.26 ? '←' : '');
          if (STICKS[action]) return controlName(labels(), action, activeLabelTheme(), effectiveGrantKind()) + ' ' + Math.round(Math.hypot(x, y) * 100) + '%';
          return controlName(labels(), action, activeLabelTheme(), effectiveGrantKind());
        });
      if (isFnActive()) summary.unshift(fnLocked ? 'FN 🔒' : 'FN');
      if (autoWalkLocked) summary.push('🔒 Andar');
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
    if (touch.id === 'ls' && touch.autoWalkArmed && current().autoWalkEnabled) {
      autoWalkLocked = true;
    }
    if (![...touches.values()].some(item => item.id === touch.id)) {
      const ref = keys.get(touch.id);
      if (ref) {
        ref.button.classList.remove('is-pressed', 'is-floating-active');
        ref.cap.setPressed?.(false);
        if (touch.floating) {
          ref.floatBox = null;
          place(touch.id);
        }
      }
      if (touch.id === 'fn') {
        fnHeld = false;
        syncFnVisuals();
      }
    }
    if (touch.id === 'ls') updateAutoWalkUi(false, false);
    send();
  }
  function release() {
    if (drag?.moved) save();
    drag = null;
    const hadExtra = autoWalkLocked || fnHeld || fnLocked;
    autoWalkLocked = false;
    fnHeld = false;
    fnLocked = false;
    updateAutoWalkUi(false, false);
    syncFnVisuals();
    if (!touches.size && !hadExtra && mode !== 'play') return;
    const hadFloating = [...touches.values()].some(item => item.floating);
    touches.clear();
    for (const [keyId, { button: btn, cap }] of keys.entries()) {
      btn.classList.remove('is-pressed', 'is-floating-active');
      cap.setPressed?.(false);
      if (hadFloating && keyId === 'ls') place('ls');
    }
    send();
  }
  function panel(devicesVisible) {
    setTesting(false);
    setGalleryOpen(false);
    if (devicesVisible) setSeeThrough(false);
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
    clearGhostFade();
    if (next !== 'edit') {
      setSeeThrough(false);
      setGalleryOpen(false);
    }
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
    syncFloatZone();
    if (next === 'play') scheduleGhostFade();
    onMode(next);
  }
  function open() {
    changeMode('edit');
    viewport.append(canvas);
    if (!dialog.open) dialog.showModal();
    panel(false);
    refresh();
  }
  function enterPlayMode() {
    const empty = current().touch && !Object.values(current().items).some(item => item.shown);
    if (!grant || empty) return false;
    setTesting(false);
    changeMode('play');
    hudField.append(canvas);
    hudField.hidden = !current().touch;
    full.textContent = document.fullscreenElement ? 'Reduzir' : 'Tela cheia';
    syncThemeControls();
    buildBoard();
    choose(selected);
    syncFloatZone();
    fit();
    scheduleGhostFade();
    document.activeElement?.blur?.();
    return true;
  }
  function launch() {
    if (!grant || mode !== 'edit' || play.disabled) return;
    enterPlayMode();
  }
  function resumePlay() {
    if (mode === 'play') return true;
    return enterPlayMode();
  }
  function close() {
    if (mode !== 'off') changeMode('off');
  }
  listen(hudBar, 'pointerdown', () => {
    if (mode === 'play') scheduleGhostFade();
  });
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
  syncThemeControls();
  function getProfileSnapshot() {
    const prof = current();
    return {
      labelTheme: activeLabelTheme(),
      layoutPreset: prof.preset || 'full',
      activeLayout: store.active || 'full',
      invertX: Boolean(prof.items?.rs?.flipX),
      invertY: Boolean(prof.items?.rs?.flipY),
      sensitivity: Number.isFinite(prof.items?.rs?.gain) ? prof.items.rs.gain : 100,
    };
  }
  function applyProfileSnapshot(snap) {
    if (!snap || typeof snap !== 'object') return getProfileSnapshot();
    const targetId = typeof snap.activeLayout === 'string' && Object.hasOwn(store.profiles, snap.activeLayout)
      ? snap.activeLayout
      : typeof snap.layoutPreset === 'string' && Object.hasOwn(store.profiles, snap.layoutPreset)
        ? snap.layoutPreset
        : null;
    if (targetId && targetId !== store.active) {
      store.active = targetId;
      devices.setProfile(targetId);
    }
    const prof = current();
    if (snap.labelTheme !== undefined) {
      prof.labelTheme = normalizeLabelTheme(snap.labelTheme);
    }
    if (prof.items?.rs) {
      if (typeof snap.invertX === 'boolean') prof.items.rs.flipX = snap.invertX;
      if (typeof snap.invertY === 'boolean') prof.items.rs.flipY = snap.invertY;
      if (Number.isFinite(Number(snap.sensitivity))) {
        const rawSens = Number(snap.sensitivity);
        const pct = rawSens > 0 && rawSens <= 5 ? Math.round(rawSens * 100) : Math.round(rawSens);
        prof.items.rs.gain = clamp(pct, 50, 175);
      }
    }
    syncThemeControls();
    if (mode === 'edit') {
      refresh();
    } else if (mode === 'play') {
      buildBoard();
      syncFloatZone();
      fit();
    }
    save();
    return getProfileSnapshot();
  }
  return {
    open,
    showDevices() { open(); panel(true); },
    close,
    releaseAll: release,
    resumePlay,
    isPlaying: () => mode === 'play',
    motionLayout: () => current().preset,
    getLabelTheme: activeLabelTheme,
    setLabelTheme,
    getProfileSnapshot,
    applyProfileSnapshot,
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
      const prevKind = grant?.kind;
      grant = next;
      if (prevKind !== grant?.kind && activeLabelTheme() === 'auto' && mode !== 'off') {
        buildBoard();
        if (mode === 'edit') choose(selected);
        else fit();
      }
      updateGrant();
    },
    destroy() {
      close();
      clearTimeout(tipTimer);
      clearGhostFade();
      listeners.abort();
      observer.disconnect();
      devices.destroy();
      hud.remove();
      dialog.remove();
      profiles.remove();
    },
  };
}
