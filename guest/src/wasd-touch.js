// KamiHub v1.6.0 • Controle Híbrido WASD + Mouse no Touch com Editor Completo,
// Botões Customizáveis A–Z, Camada FN, Analógico Flutuante + Auto-Walk, 6 Presets,
// Espelhamento Canhoto, QTE 20 Hz, Modo Fantasma, Inverter Eixos e Editor Offline.
// Zero manipulação insegura de markup: DOM 100% construído via createElement/textContent.
// Funções puras testáveis em Node sem dependência de DOM.

import {
  CODE_TO_SCANCODE,
  computeTrackpadDelta,
  mapTouchToHostNorm,
} from './remote-desk-input.js?v=194';

export const WASD_STORAGE_KEY = 'kh.wasd.touch.1';
const MOVE_COALESCE_MS = 8;
const GHOST_IDLE_MS = 3500;
const QTE_HALF_PERIOD_MS = 25; // 20 Hz (25 ms ligado / 25 ms desligado)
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
const HOTBAR_FN_KEYS = Object.freeze(['6', '7', '8', '9', '0']);

// Mantém exatamente os 14 widgets base para 100% de retrocompatibilidade.
export const WASD_WIDGET_IDS = Object.freeze([
  'stick', 'Space', 'Left', 'Right', 'E', 'Shift', 'Ctrl', 'Q', 'R', 'F', 'Esc', 'Tab', 'hotbar', 'wheel',
]);

export const WASD_OPTIONAL_WIDGET_IDS = Object.freeze(['fn', 'qte']);
export const WASD_ALL_BUILTIN_IDS = Object.freeze([...WASD_WIDGET_IDS, ...WASD_OPTIONAL_WIDGET_IDS]);
export const MAX_CUSTOM_WASD_BUTTONS = 8;
export const WASD_CUSTOM_IDS = Object.freeze([
  'custom_1', 'custom_2', 'custom_3', 'custom_4',
  'custom_5', 'custom_6', 'custom_7', 'custom_8',
]);

const REMAPPABLE_BUILTIN_IDS = new Set([
  'Space', 'Left', 'Right', 'E', 'Shift', 'Ctrl', 'Q', 'R', 'F', 'Esc', 'Tab',
]);

const SECONDARY_WIDGET_IDS = new Set(['Esc', 'Tab', 'hotbar', 'wheel', 'fn']);

// Catálogo categorizado com todas as teclas suportadas em CODE_TO_SCANCODE + Mouse.
function buildAllKeyChoices() {
  const list = [];
  const seen = new Set();
  const add = (code, label, shortLabel, category, kind = 'key', mouseButton = null) => {
    if (seen.has(code)) return;
    seen.add(code);
    list.push(Object.freeze({
      code,
      label,
      shortLabel,
      category,
      kind,
      ...(mouseButton ? { mouseButton } : {}),
    }));
  };

  for (let i = 0; i < 26; i++) {
    const ch = String.fromCharCode(65 + i);
    add(`Key${ch}`, `Tecla ${ch}`, ch, 'Letras A–Z');
  }
  for (const d of ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0']) {
    add(`Digit${d}`, `Número ${d}`, d, 'Números 0–9');
  }
  for (let i = 1; i <= 12; i++) {
    add(`F${i}`, `F${i}`, `F${i}`, 'F1–F12');
  }

  const systemSpecs = [
    ['Space', 'Espaço', 'Espaço'],
    ['ShiftLeft', 'Shift (Esq)', 'Shift'],
    ['ShiftRight', 'Shift (Dir)', 'RShift'],
    ['ControlLeft', 'Ctrl (Esq)', 'Ctrl'],
    ['ControlRight', 'Ctrl (Dir)', 'RCtrl'],
    ['AltLeft', 'Alt (Esq)', 'Alt'],
    ['AltRight', 'AltGr (Dir)', 'AltGr'],
    ['Tab', 'Tab', 'Tab'],
    ['Escape', 'Esc', 'Esc'],
    ['Enter', 'Enter', 'Enter'],
    ['NumpadEnter', 'Enter Num', 'NEnt'],
    ['Backspace', 'Backspace', 'Bksp'],
    ['CapsLock', 'Caps Lock', 'Caps'],
    ['Insert', 'Insert', 'Ins'],
    ['Delete', 'Delete', 'Del'],
    ['Home', 'Home', 'Home'],
    ['End', 'End', 'End'],
    ['PageUp', 'Page Up', 'PgUp'],
    ['PageDown', 'Page Down', 'PgDn'],
    ['MetaLeft', 'Win (Esq)', 'Win'],
    ['MetaRight', 'Win (Dir)', 'RWin'],
    ['PrintScreen', 'Print Screen', 'PrtSc'],
  ];
  for (const [code, label, shortLabel] of systemSpecs) {
    if (Object.hasOwn(CODE_TO_SCANCODE, code)) {
      add(code, label, shortLabel, 'Espaço / Sistema');
    }
  }

  const arrowSpecs = [
    ['ArrowUp', 'Seta Cima (↑)', '↑'],
    ['ArrowDown', 'Seta Baixo (↓)', '↓'],
    ['ArrowLeft', 'Seta Esquerda (←)', '←'],
    ['ArrowRight', 'Seta Direita (→)', '→'],
  ];
  for (const [code, label, shortLabel] of arrowSpecs) {
    add(code, label, shortLabel, 'Setas');
  }

  const symbolSpecs = [
    ['Minus', 'Menos (-)', '-'],
    ['Equal', 'Igual (=)', '='],
    ['BracketLeft', 'Colchete ([)', '['],
    ['BracketRight', 'Colchete (])', ']'],
    ['Semicolon', 'Ponto e Vírgula (;/ç)', ';'],
    ['Quote', "Aspas (')", "'"],
    ['Backquote', 'Crase (`)', '`'],
    ['Backslash', 'Barra Invertida (\\)', '\\'],
    ['Comma', 'Vírgula (,)', ','],
    ['Period', 'Ponto (.)', '.'],
    ['Slash', 'Barra (/)', '/'],
    ['IntlBackslash', 'Barra ABNT (\\)', '\\'],
    ['IntlRo', 'Barra ABNT2 (/ ?)', '/'],
  ];
  for (const [code, label, shortLabel] of symbolSpecs) {
    if (Object.hasOwn(CODE_TO_SCANCODE, code)) {
      add(code, label, shortLabel, 'Símbolos');
    }
  }

  // Garante que nenhuma chave futura de CODE_TO_SCANCODE fique de fora.
  for (const code of Object.keys(CODE_TO_SCANCODE)) {
    if (!seen.has(code)) {
      add(code, code, code.slice(0, 6), 'Outras Teclas');
    }
  }

  add('MouseLeft', 'Mouse Esq', 'Esq', 'Mouse', 'mouse', 'Left');
  add('MouseRight', 'Mouse Dir', 'Dir', 'Mouse', 'mouse', 'Right');
  add('MouseMiddle', 'Mouse Meio', 'Meio', 'Mouse', 'mouse', 'Middle');

  return Object.freeze(list);
}

export const ALL_WASD_KEY_CHOICES = buildAllKeyChoices();

const KEY_CHOICE_MAP = new Map(ALL_WASD_KEY_CHOICES.map((c) => [c.code, c]));

export const QTE_TARGETS = Object.freeze([
  Object.freeze({ code: 'KeyE', label: 'Tecla E', shortLabel: 'E' }),
  Object.freeze({ code: 'KeyF', label: 'Tecla F', shortLabel: 'F' }),
  Object.freeze({ code: 'Space', label: 'Espaço', shortLabel: 'Espaço' }),
  Object.freeze({ code: 'MouseLeft', label: 'Mouse Esq', shortLabel: 'Esq' }),
]);

const QTE_TARGET_SET = new Set(QTE_TARGETS.map((t) => t.code));

export function normalizeQteTarget(code) {
  return QTE_TARGET_SET.has(code) ? code : 'KeyE';
}

export function isValidWasdCode(code) {
  return typeof code === 'string' && KEY_CHOICE_MAP.has(code);
}

export function shortLabelForCode(code) {
  return KEY_CHOICE_MAP.get(code)?.shortLabel || String(code || '').slice(0, 6) || '?';
}

function sanitizeLabel(raw, fallback) {
  const cleaned = String(raw ?? '')
    .replace(/[\u0000-\u001f\u007f<>]/g, '')
    .trim();
  const chars = Array.from(cleaned).slice(0, 8).join('');
  return chars || fallback;
}

const DEFAULT_WIDGET_BINDINGS = Object.freeze({
  Space: Object.freeze({ code: 'Space', label: '⬆ Pulo', fnCode: '' }),
  Left: Object.freeze({ code: 'MouseLeft', label: '🔥 Esq', fnCode: '' }),
  Right: Object.freeze({ code: 'MouseRight', label: '🎯 Dir', fnCode: '' }),
  E: Object.freeze({ code: 'KeyE', label: 'E', fnCode: 'F1' }),
  Shift: Object.freeze({ code: 'ShiftLeft', label: 'Shift', fnCode: '' }),
  Ctrl: Object.freeze({ code: 'ControlLeft', label: 'Ctrl', fnCode: '' }),
  Q: Object.freeze({ code: 'KeyQ', label: 'Q', fnCode: 'F2' }),
  R: Object.freeze({ code: 'KeyR', label: 'R', fnCode: 'F3' }),
  F: Object.freeze({ code: 'KeyF', label: 'F', fnCode: 'F4' }),
  Esc: Object.freeze({ code: 'Escape', label: 'Esc', fnCode: '' }),
  Tab: Object.freeze({ code: 'Tab', label: 'Tab', fnCode: '' }),
});

// Grupos lógicos do Controle WASD para mover, redimensionar e alinhar botões em conjunto.
export const WASD_WIDGET_GROUPS = Object.freeze({
  mouse: Object.freeze({ id: 'mouse', label: 'Mouse (Esq + Dir)', items: Object.freeze(['Left', 'Right']) }),
  actions: Object.freeze({ id: 'actions', label: 'Ações (E + Q + R + F)', items: Object.freeze(['E', 'Q', 'R', 'F']) }),
  movement: Object.freeze({ id: 'movement', label: 'Movimento (Pulo + Shift + Ctrl)', items: Object.freeze(['Space', 'Shift', 'Ctrl']) }),
  system: Object.freeze({ id: 'system', label: 'Sistema (Esc + Tab)', items: Object.freeze(['Esc', 'Tab']) }),
  items: Object.freeze({ id: 'items', label: 'Itens (Hotbar + Roda)', items: Object.freeze(['hotbar', 'wheel']) }),
  stick: Object.freeze({ id: 'stick', label: 'Analógico WASD', items: Object.freeze(['stick']) }),
});

export function wasdGroupFor(id) {
  for (const grp of Object.values(WASD_WIDGET_GROUPS)) {
    if (grp.items.includes(id)) return grp;
  }
  return null;
}

const clampNum = (v, lo, hi, fallback) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(lo, Math.min(hi, n));
};

function snapCoord(v, lo, hi, fallback) {
  return Math.round(clampNum(v, lo, hi, fallback) * 2) / 2;
}

/**
 * Desloca todos os widgets de um grupo mantendo espaçamento rígido dentro dos limites da tela.
 */
export function applyWasdGroupDrag(startPositions, dxPct, dyPct) {
  const entries = Object.entries(startPositions);
  if (!entries.length) return {};
  let minDx = -Infinity, maxDx = Infinity, minDy = -Infinity, maxDy = Infinity;
  for (const [, pos] of entries) {
    minDx = Math.max(minDx, 4 - pos.x);
    maxDx = Math.min(maxDx, 96 - pos.x);
    minDy = Math.max(minDy, 12 - pos.y);
    maxDy = Math.min(maxDy, 95 - pos.y);
  }
  const cdx = clampNum(dxPct, minDx, maxDx, 0);
  const cdy = clampNum(dyPct, minDy, maxDy, 0);
  const out = {};
  for (const [id, pos] of entries) {
    out[id] = {
      x: snapCoord(pos.x + cdx, 4, 96, pos.x),
      y: snapCoord(pos.y + cdy, 12, 95, pos.y),
    };
  }
  return out;
}

/**
 * Alinha os botões visíveis de um grupo WASD (linha limpa ou grade 2x2 para 4 teclas de ação).
 */
export function alignWasdGroup(widgets, group) {
  if (!group) return false;
  const visible = group.items.filter((id) => widgets[id]?.visible);
  if (visible.length < 2) return false;
  const cx = visible.reduce((s, id) => s + widgets[id].x, 0) / visible.length;
  const cy = visible.reduce((s, id) => s + widgets[id].y, 0) / visible.length;

  if (visible.length === 4) {
    const dx = 5.5;
    const dy = 8.5;
    const bx = clampNum(cx, 4 + dx, 96 - dx, cx);
    const by = clampNum(cy, 12 + dy, 95 - dy, cy);
    const offsets = [[-dx, -dy], [dx, -dy], [-dx, dy], [dx, dy]];
    visible.forEach((id, i) => {
      widgets[id].x = snapCoord(bx + offsets[i][0], 4, 96, bx);
      widgets[id].y = snapCoord(by + offsets[i][1], 12, 95, by);
    });
    return true;
  }

  const gap = group.id === 'system' ? 9 : group.id === 'items' ? 24 : 12;
  const span = (visible.length - 1) * gap;
  const startX = clampNum(cx - span / 2, 6, 94 - span, 10);
  const rowY = snapCoord(cy, 14, 93, cy);
  visible.forEach((id, i) => {
    widgets[id].x = snapCoord(startX + i * gap, 4, 96, startX);
    widgets[id].y = rowY;
  });
  return true;
}

const WIDGET_LABELS = Object.freeze({
  stick: 'Analógico WASD',
  Space: 'Pulo (Espaço)',
  Left: 'Clique Esq',
  Right: 'Clique Dir',
  E: 'Tecla E',
  Shift: 'Shift',
  Ctrl: 'Ctrl',
  Q: 'Tecla Q',
  R: 'Tecla R',
  F: 'Tecla F',
  Esc: 'Esc',
  Tab: 'Tab',
  hotbar: 'Hotbar 1-5',
  wheel: 'Roda Mouse',
  fn: 'Camada FN',
  qte: '⚡ QTE 20Hz',
});

function freezePreset(preset) {
  const widgets = {};
  for (const id of WASD_ALL_BUILTIN_IDS) {
    const def = preset.widgets[id] || (
      id === 'fn'
        ? { x: 25, y: 90, scale: 0.92, visible: false }
        : { x: 63, y: 46, scale: 0.95, visible: false }
    );
    const binding = DEFAULT_WIDGET_BINDINGS[id];
    widgets[id] = Object.freeze({
      x: def.x,
      y: def.y,
      scale: def.scale,
      visible: Boolean(def.visible),
      ...(binding ? {
        code: def.code || binding.code,
        label: def.label || binding.label,
        fnCode: def.fnCode !== undefined ? def.fnCode : binding.fnCode,
      } : {}),
    });
  }
  const customButtons = Object.freeze(
    (preset.customButtons || []).slice(0, MAX_CUSTOM_WASD_BUTTONS).map((b, idx) => Object.freeze({
      id: b.id || WASD_CUSTOM_IDS[idx],
      x: b.x,
      y: b.y,
      scale: b.scale ?? 0.94,
      code: b.code,
      label: b.label,
      fnCode: b.fnCode || '',
      visible: b.visible !== false,
    })),
  );
  return Object.freeze({
    id: preset.id,
    label: preset.label,
    shortLabel: preset.shortLabel || preset.label,
    opacity: preset.opacity,
    floatingStick: Boolean(preset.floatingStick),
    ghostFade: Boolean(preset.ghostFade),
    invertX: Boolean(preset.invertX),
    invertY: Boolean(preset.invertY),
    qteTarget: normalizeQteTarget(preset.qteTarget || 'KeyE'),
    widgets: Object.freeze(widgets),
    customButtons,
  });
}

// 6 presets prontos por gênero em 1 toque (Roblox, FPS Competitivo, TPS / RE5, RPG / MMO, Sandbox / Blocos, Limpo).
export const WASD_PRESETS = Object.freeze({
  roblox: freezePreset({
    id: 'roblox',
    label: 'Roblox',
    shortLabel: 'Roblox',
    opacity: 0.86,
    qteTarget: 'KeyE',
    widgets: {
      stick:  { x: 15, y: 72, scale: 1.05, visible: true },
      Space:  { x: 89, y: 79, scale: 1.18, visible: true },
      Left:   { x: 76, y: 65, scale: 1.0,  visible: true },
      Right:  { x: 79, y: 44, scale: 0.9,  visible: true },
      E:      { x: 90, y: 56, scale: 1.0,  visible: true },
      Shift:  { x: 67, y: 82, scale: 0.95, visible: true },
      Ctrl:   { x: 29, y: 84, scale: 0.9,  visible: false },
      Q:      { x: 29, y: 62, scale: 0.9,  visible: false },
      R:      { x: 74, y: 84, scale: 0.9,  visible: false },
      F:      { x: 90, y: 36, scale: 0.9,  visible: false },
      Esc:    { x: 7,  y: 25, scale: 0.88, visible: true },
      Tab:    { x: 7,  y: 36, scale: 0.88, visible: true },
      hotbar: { x: 45, y: 90, scale: 0.92, visible: true },
      wheel:  { x: 93, y: 27, scale: 0.88, visible: false },
      fn:     { x: 25, y: 90, scale: 0.92, visible: false },
      qte:    { x: 63, y: 46, scale: 0.95, visible: false },
    },
    customButtons: [],
  }),
  fps: freezePreset({
    id: 'fps',
    label: 'FPS Competitivo',
    shortLabel: 'FPS',
    opacity: 0.86,
    qteTarget: 'KeyE',
    widgets: {
      stick:  { x: 15, y: 72, scale: 1.05, visible: true },
      Left:   { x: 88, y: 73, scale: 1.15, visible: true },
      Right:  { x: 75, y: 55, scale: 1.04, visible: true },
      Space:  { x: 89, y: 49, scale: 1.0,  visible: true },
      R:      { x: 75, y: 80, scale: 0.95, visible: true },
      E:      { x: 64, y: 68, scale: 0.95, visible: true },
      F:      { x: 64, y: 50, scale: 0.9,  visible: true },
      Q:      { x: 29, y: 56, scale: 0.9,  visible: true },
      Shift:  { x: 9,  y: 45, scale: 0.92, visible: true },
      Ctrl:   { x: 29, y: 83, scale: 0.92, visible: true },
      Esc:    { x: 7,  y: 25, scale: 0.88, visible: true },
      Tab:    { x: 7,  y: 36, scale: 0.88, visible: true },
      hotbar: { x: 49, y: 90, scale: 0.9,  visible: true },
      wheel:  { x: 93, y: 27, scale: 0.88, visible: true },
      fn:     { x: 25, y: 90, scale: 0.92, visible: false },
      qte:    { x: 63, y: 34, scale: 0.95, visible: false },
    },
    customButtons: [],
  }),
  tps: freezePreset({
    id: 'tps',
    label: 'TPS / RE5',
    shortLabel: 'TPS/RE5',
    opacity: 0.86,
    qteTarget: 'KeyF',
    widgets: {
      stick:  { x: 15, y: 72, scale: 1.05, visible: true },
      Left:   { x: 88, y: 74, scale: 1.14, visible: true },
      Right:  { x: 74, y: 58, scale: 1.12, visible: true },
      F:      { x: 90, y: 52, scale: 1.04, visible: true },
      R:      { x: 75, y: 82, scale: 0.98, visible: true },
      E:      { x: 63, y: 70, scale: 0.96, visible: true },
      Space:  { x: 89, y: 35, scale: 0.95, visible: true },
      Shift:  { x: 29, y: 82, scale: 0.96, visible: true },
      Q:      { x: 28, y: 56, scale: 0.92, visible: true },
      Ctrl:   { x: 29, y: 69, scale: 0.9,  visible: false },
      Esc:    { x: 7,  y: 25, scale: 0.88, visible: true },
      Tab:    { x: 7,  y: 36, scale: 0.88, visible: true },
      hotbar: { x: 48, y: 90, scale: 0.9,  visible: true },
      wheel:  { x: 93, y: 24, scale: 0.88, visible: false },
      fn:     { x: 25, y: 90, scale: 0.9,  visible: false },
      qte:    { x: 62, y: 45, scale: 0.98, visible: true },
    },
    customButtons: [],
  }),
  rpg: freezePreset({
    id: 'rpg',
    label: 'RPG / MMO',
    shortLabel: 'RPG',
    opacity: 0.86,
    qteTarget: 'KeyE',
    widgets: {
      stick:  { x: 14, y: 72, scale: 1.02, visible: true },
      Space:  { x: 89, y: 80, scale: 1.1,  visible: true },
      Left:   { x: 76, y: 68, scale: 0.96, visible: true },
      Right:  { x: 76, y: 51, scale: 0.92, visible: true },
      E:      { x: 90, y: 62, scale: 0.96, visible: true, fnCode: 'F1' },
      Q:      { x: 64, y: 62, scale: 0.92, visible: true, fnCode: 'F2' },
      R:      { x: 64, y: 78, scale: 0.92, visible: true, fnCode: 'F3' },
      F:      { x: 90, y: 46, scale: 0.92, visible: true, fnCode: 'F4' },
      Shift:  { x: 28, y: 82, scale: 0.9,  visible: true },
      Ctrl:   { x: 28, y: 68, scale: 0.88, visible: false },
      Esc:    { x: 7,  y: 25, scale: 0.86, visible: true },
      Tab:    { x: 7,  y: 36, scale: 0.88, visible: true },
      hotbar: { x: 50, y: 90, scale: 0.94, visible: true },
      wheel:  { x: 93, y: 24, scale: 0.86, visible: false },
      fn:     { x: 27, y: 90, scale: 0.92, visible: true },
      qte:    { x: 63, y: 44, scale: 0.92, visible: false },
    },
    customButtons: [
      { id: 'custom_1', x: 89, y: 31, scale: 0.9, code: 'KeyI', label: 'I Inv', fnCode: 'KeyB', visible: true },
      { id: 'custom_2', x: 78, y: 31, scale: 0.9, code: 'KeyM', label: 'M Mapa', fnCode: 'KeyJ', visible: true },
    ],
  }),
  sandbox: freezePreset({
    id: 'sandbox',
    label: 'Sandbox / Blocos',
    shortLabel: 'Sandbox',
    opacity: 0.86,
    qteTarget: 'MouseLeft',
    widgets: {
      stick:  { x: 15, y: 72, scale: 1.05, visible: true },
      Left:   { x: 75, y: 70, scale: 1.2,  visible: true },
      Right:  { x: 75, y: 46, scale: 1.2,  visible: true },
      Space:  { x: 90, y: 76, scale: 1.16, visible: true },
      E:      { x: 90, y: 54, scale: 1.02, visible: true },
      Q:      { x: 90, y: 36, scale: 0.95, visible: true },
      Shift:  { x: 29, y: 82, scale: 1.0,  visible: true },
      Ctrl:   { x: 29, y: 66, scale: 0.9,  visible: false },
      R:      { x: 63, y: 78, scale: 0.9,  visible: false },
      F:      { x: 63, y: 58, scale: 0.9,  visible: false },
      Esc:    { x: 7,  y: 25, scale: 0.88, visible: true },
      Tab:    { x: 7,  y: 36, scale: 0.88, visible: false },
      hotbar: { x: 49, y: 90, scale: 0.96, visible: true },
      wheel:  { x: 93, y: 23, scale: 0.88, visible: true },
      fn:     { x: 26, y: 90, scale: 0.9,  visible: true },
      qte:    { x: 62, y: 38, scale: 0.92, visible: false },
    },
    customButtons: [],
  }),
  clean: freezePreset({
    id: 'clean',
    label: 'Limpo',
    shortLabel: 'Limpo',
    opacity: 0.8,
    qteTarget: 'KeyE',
    widgets: {
      stick:  { x: 15, y: 73, scale: 1.05, visible: true },
      Space:  { x: 89, y: 79, scale: 1.15, visible: true },
      Left:   { x: 76, y: 76, scale: 0.98, visible: true },
      Right:  { x: 79, y: 52, scale: 0.9,  visible: false },
      E:      { x: 89, y: 56, scale: 0.98, visible: true },
      Shift:  { x: 66, y: 83, scale: 0.92, visible: false },
      Ctrl:   { x: 29, y: 84, scale: 0.9,  visible: false },
      Q:      { x: 29, y: 62, scale: 0.9,  visible: false },
      R:      { x: 74, y: 84, scale: 0.9,  visible: false },
      F:      { x: 90, y: 36, scale: 0.9,  visible: false },
      Esc:    { x: 7,  y: 25, scale: 0.86, visible: true },
      Tab:    { x: 16, y: 25, scale: 0.86, visible: false },
      hotbar: { x: 45, y: 90, scale: 0.9,  visible: false },
      wheel:  { x: 93, y: 27, scale: 0.88, visible: false },
      fn:     { x: 25, y: 90, scale: 0.9,  visible: false },
      qte:    { x: 63, y: 46, scale: 0.92, visible: false },
    },
    customButtons: [],
  }),
});

// Alias retrocompatível da v1.5.2/v1.5.3.
export const WASD_LAYOUT_PRESETS = WASD_PRESETS;

function normalizeCustomButton(raw, fallbackId) {
  const id = WASD_CUSTOM_IDS.includes(raw?.id) ? raw.id : fallbackId;
  const code = isValidWasdCode(raw?.code) ? raw.code : 'KeyG';
  const fnCode = isValidWasdCode(raw?.fnCode) ? raw.fnCode : '';
  return {
    id,
    x: snapCoord(raw?.x, 4, 96, 56),
    y: snapCoord(raw?.y, 12, 95, 48),
    scale: Math.round(clampNum(raw?.scale, 0.6, 1.6, 0.95) * 20) / 20,
    code,
    label: sanitizeLabel(raw?.label, shortLabelForCode(code)),
    fnCode,
    visible: raw?.visible !== false,
  };
}

/**
 * Normaliza um layout customizado garantindo coordenadas válidas (%), escala (0.6..1.6),
 * visibilidade booleana, opacidade (0.3..1.0), flags extras e até 8 botões customizados.
 * @param {object | null | undefined} raw
 * @param {string} [presetId]
 */
export function normalizeWasdLayout(raw, presetId = 'roblox') {
  const resolvedPreset = Object.hasOwn(WASD_PRESETS, raw?.preset)
    ? raw.preset
    : Object.hasOwn(WASD_PRESETS, presetId)
      ? presetId
      : 'roblox';
  const base = WASD_PRESETS[resolvedPreset];
  const opacity = Math.round(clampNum(raw?.opacity, 0.3, 1.0, base.opacity) * 100) / 100;
  const rawWidgets = raw?.widgets && typeof raw.widgets === 'object' ? raw.widgets : {};
  const widgets = {};

  for (const id of WASD_ALL_BUILTIN_IDS) {
    const def = base.widgets[id];
    const w = rawWidgets[id] && typeof rawWidgets[id] === 'object' ? rawWidgets[id] : {};
    const entry = {
      x: snapCoord(w.x, 4, 96, def.x),
      y: snapCoord(w.y, 12, 95, def.y),
      scale: Math.round(clampNum(w.scale, 0.6, 1.6, def.scale) * 20) / 20,
      visible: typeof w.visible === 'boolean' ? w.visible : def.visible,
    };
    if (REMAPPABLE_BUILTIN_IDS.has(id)) {
      const defBind = DEFAULT_WIDGET_BINDINGS[id];
      const code = isValidWasdCode(w.code) ? w.code : (def.code || defBind.code);
      const labelFallback = code === (def.code || defBind.code)
        ? (def.label || defBind.label)
        : shortLabelForCode(code);
      entry.code = code;
      entry.label = sanitizeLabel(w.label, labelFallback);
      entry.fnCode = typeof w.fnCode === 'string'
        ? (isValidWasdCode(w.fnCode) ? w.fnCode : '')
        : (def.fnCode ?? defBind.fnCode ?? '');
    }
    widgets[id] = entry;
  }

  const rawCustom = Array.isArray(raw?.customButtons)
    ? raw.customButtons
    : (raw?.customButtons === undefined ? base.customButtons : []);
  const usedIds = new Set();
  const customButtons = [];
  for (const item of rawCustom) {
    if (customButtons.length >= MAX_CUSTOM_WASD_BUTTONS) break;
    if (!item || typeof item !== 'object') continue;
    const nextFreeId = WASD_CUSTOM_IDS.find((cid) => !usedIds.has(cid));
    if (!nextFreeId) break;
    const norm = normalizeCustomButton(item, nextFreeId);
    if (usedIds.has(norm.id)) norm.id = nextFreeId;
    usedIds.add(norm.id);
    customButtons.push(norm);
  }

  return {
    preset: resolvedPreset,
    opacity,
    floatingStick: typeof raw?.floatingStick === 'boolean' ? raw.floatingStick : Boolean(base.floatingStick),
    ghostFade: typeof raw?.ghostFade === 'boolean' ? raw.ghostFade : Boolean(base.ghostFade),
    invertX: typeof raw?.invertX === 'boolean' ? raw.invertX : Boolean(base.invertX),
    invertY: typeof raw?.invertY === 'boolean' ? raw.invertY : Boolean(base.invertY),
    qteTarget: normalizeQteTarget(raw?.qteTarget ?? base.qteTarget),
    widgets,
    customButtons,
  };
}

/**
 * Espelha horizontalmente (x -> 100 - x) todas as posições de um layout WASD para canhotos/destros.
 * Função pura: nunca muta o objeto de entrada.
 */
export function mirrorWasdLayout(layout) {
  if (!layout || typeof layout !== 'object') {
    return mirrorWasdLayout(normalizeWasdLayout(null, 'roblox'));
  }
  const mirrorX = (x) => snapCoord(100 - Number(x), 4, 96, 50);

  if (layout.widgets && typeof layout.widgets === 'object') {
    const widgets = {};
    for (const [id, w] of Object.entries(layout.widgets)) {
      if (w && typeof w === 'object' && Number.isFinite(Number(w.x))) {
        widgets[id] = { ...w, x: mirrorX(w.x) };
      } else {
        widgets[id] = w;
      }
    }
    const customButtons = Array.isArray(layout.customButtons)
      ? layout.customButtons.map((b) => (
        b && typeof b === 'object' && Number.isFinite(Number(b.x))
          ? { ...b, x: mirrorX(b.x) }
          : b
      ))
      : [];
    return {
      ...layout,
      widgets,
      customButtons,
    };
  }

  // Fallback para mapas simples de widgets { stick: { x, y }, ... }
  const out = {};
  for (const [id, w] of Object.entries(layout)) {
    if (w && typeof w === 'object' && Number.isFinite(Number(w.x))) {
      out[id] = { ...w, x: mirrorX(w.x) };
    } else {
      out[id] = w;
    }
  }
  return out;
}

export function applyCameraInvert(dx, dy, invertX = false, invertY = false) {
  const rx = Number.isFinite(dx) ? (invertX ? -dx : dx) : 0;
  const ry = Number.isFinite(dy) ? (invertY ? -dy : dy) : 0;
  return { dx: rx === 0 ? 0 : rx, dy: ry === 0 ? 0 : ry };
}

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

export function diffHeldKeys(prevSet, nextMap) {
  const prev = prevSet instanceof Set ? prevSet : new Set(prevSet || []);
  const nextActive = new Set();
  if (nextMap instanceof Set) {
    for (const k of nextMap) if (typeof k === 'string' && k) nextActive.add(k);
  } else if (nextMap instanceof Map) {
    for (const [k, on] of nextMap.entries()) if (on && typeof k === 'string' && k) nextActive.add(k);
  } else if (nextMap && typeof nextMap === 'object') {
    for (const [k, on] of Object.entries(nextMap)) if (on) nextActive.add(k);
  }
  const press = [];
  const release = [];
  for (const k of nextActive) if (!prev.has(k)) press.push(k);
  for (const k of prev) if (!nextActive.has(k)) release.push(k);
  return { press, release };
}

export const WASD_MODES = Object.freeze(['orbit', 'camera', 'inventory']);

export function normalizeWasdMode(raw) {
  return raw === 'camera' || raw === 'inventory' || raw === 'orbit' ? raw : 'orbit';
}

function resolveActionFromCode(code) {
  const choice = KEY_CHOICE_MAP.get(code);
  if (choice?.kind === 'mouse' && choice.mouseButton) {
    return { kind: 'mouse', button: choice.mouseButton, code };
  }
  if (resolveWasdScancode(code)) {
    return { kind: 'key', keyId: code, code };
  }
  return null;
}

function populateKeySelect(selectEl, includeNone = false) {
  selectEl.replaceChildren();
  if (includeNone) {
    const noneOpt = document.createElement('option');
    noneOpt.value = '';
    noneOpt.textContent = 'Nenhum';
    selectEl.append(noneOpt);
  }
  const groups = new Map();
  for (const choice of ALL_WASD_KEY_CHOICES) {
    if (!groups.has(choice.category)) {
      const og = document.createElement('optgroup');
      og.label = choice.category;
      groups.set(choice.category, og);
      selectEl.append(og);
    }
    const opt = document.createElement('option');
    opt.value = choice.code;
    opt.textContent = choice.label;
    groups.get(choice.category).append(opt);
  }
}

function loadPrefs() {
  const defaults = {
    mode: 'orbit',
    autoSprint: true,
    sensIdx: 1,
    layout: normalizeWasdLayout(null, 'roblox'),
  };
  try {
    const raw = localStorage.getItem(WASD_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    const mode = normalizeWasdMode(parsed?.mode);
    const autoSprint = typeof parsed?.autoSprint === 'boolean' ? parsed.autoSprint : true;
    const idx = Number(parsed?.sensIdx);
    const sensIdx = Number.isInteger(idx) && idx >= 0 && idx < WASD_SENSITIVITIES.length ? idx : 1;
    const layout = normalizeWasdLayout(parsed?.layout, parsed?.layout?.preset || 'roblox');
    return { mode, autoSprint, sensIdx, layout };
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
  let grant = null;
  let active = false;
  let editing = false;
  let offlineEditing = false;
  let offlineBackdrop = null;
  let groupEditMode = false;
  let selectedWidgetId = 'Space';
  let mode = prefs.mode;
  let autoSprint = prefs.autoSprint;
  let sensIdx = prefs.sensIdx;
  let layout = prefs.layout;
  let activeHotbar = '1';
  let camMenuOpen = false;

  // Camada FN (segurar ou duplo-toque trava)
  let fnHeld = false;
  let fnLocked = false;
  let fnPointerId = null;
  let lastFnTapAt = 0;

  // Trava Auto-Walk no Analógico WASD
  let autoWalkActive = false;
  let autoWalkArmed = false;
  let autoWalkGraceTimer = null;

  // QTE 20 Hz
  let qteHeld = false;
  let qtePointerId = null;
  let qtePulseHigh = false;
  let qteTimer = null;

  // Modo Fantasma (auto-fade 3500 ms em botões secundários)
  let ghostTimer = null;
  let ghostIdle = false;

  const transmittedKeys = new Set();
  const transmittedMouse = new Set();

  let stickKeys = { W: false, A: false, S: false, D: false, Shift: false };
  const buttonKeyPointers = new Map(); // pointerId -> { keyId, btnEl }
  const mouseBtnPointers = new Map();  // pointerId -> { button, btnEl }

  let stickPointer = null;
  let lookPointer = null;
  let editDrag = null;

  let accumRelDx = 0;
  let accumRelDy = 0;
  let relFlushTimer = null;
  let lastRelSentAt = 0;

  let pendingAbsNorm = null;
  let absFlushTimer = null;
  let lastAbsSentAt = 0;

  function persist() {
    savePrefs({ mode, autoSprint, sensIdx, layout });
  }

  function isFnActive() {
    return fnHeld || fnLocked;
  }

  function isCustomId(id) {
    return typeof id === 'string' && id.startsWith('custom_');
  }

  function getWidgetConfig(id) {
    if (isCustomId(id)) {
      return layout.customButtons.find((b) => b.id === id) || null;
    }
    return layout.widgets[id] || null;
  }

  function isRemappableId(id) {
    return REMAPPABLE_BUILTIN_IDS.has(id) || isCustomId(id);
  }

  // -------------------- Envio HID seguro --------------------

  function sendHid(event) {
    const client = getClient?.();
    if (!client?.sendInputEvent) return false;
    return Boolean(client.sendInputEvent(event));
  }

  function sendKeyEdge(keyId, pressed) {
    if (pressed && (!grant?.keyboard || editing || offlineEditing)) return false;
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
    if (pressed && (!grant?.mouse || editing || offlineEditing)) return false;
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
    for (const [k, on] of Object.entries(stickKeys)) if (on) desired[k] = true;
    if (autoWalkActive) {
      desired.W = true;
      if (autoSprint) desired.Shift = true;
    }
    for (const { keyId } of buttonKeyPointers.values()) desired[keyId] = true;
    if (qteHeld && qtePulseHigh) {
      const qteAct = resolveActionFromCode(layout.qteTarget);
      if (qteAct?.kind === 'key') desired[qteAct.keyId] = true;
    }
    const { press, release } = diffHeldKeys(transmittedKeys, desired);
    for (const k of release) sendKeyEdge(k, false);
    for (const k of press) sendKeyEdge(k, true);
  }

  function syncCombinedMouseButtons() {
    const qteAct = qteHeld && qtePulseHigh ? resolveActionFromCode(layout.qteTarget) : null;
    const wantLeft = [...mouseBtnPointers.values()].some((p) => p.button === 'Left')
      || Boolean(lookPointer?.invDragging)
      || (qteAct?.kind === 'mouse' && qteAct.button === 'Left');
    const wantRight = [...mouseBtnPointers.values()].some((p) => p.button === 'Right')
      || Boolean(lookPointer?.orbitDragging)
      || (qteAct?.kind === 'mouse' && qteAct.button === 'Right');
    const wantMiddle = [...mouseBtnPointers.values()].some((p) => p.button === 'Middle')
      || (qteAct?.kind === 'mouse' && qteAct.button === 'Middle');

    if (wantLeft && !transmittedMouse.has('Left')) sendMouseButtonEdge('Left', true);
    if (!wantLeft && transmittedMouse.has('Left')) sendMouseButtonEdge('Left', false);
    if (wantRight && !transmittedMouse.has('Right')) sendMouseButtonEdge('Right', true);
    if (!wantRight && transmittedMouse.has('Right')) sendMouseButtonEdge('Right', false);
    if (wantMiddle && !transmittedMouse.has('Middle')) sendMouseButtonEdge('Middle', true);
    if (!wantMiddle && transmittedMouse.has('Middle')) sendMouseButtonEdge('Middle', false);
  }

  function flushMouseMoveRel() {
    if (relFlushTimer) {
      clearTimeout(relFlushTimer);
      relFlushTimer = null;
    }
    if (!grant?.mouse || !active || editing || offlineEditing) {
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
    if (!grant?.mouse || !active || editing || offlineEditing) return;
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
    if (!pendingAbsNorm || !grant?.mouse || !active || editing || offlineEditing) {
      pendingAbsNorm = null;
      return;
    }
    const norm = pendingAbsNorm;
    pendingAbsNorm = null;
    lastAbsSentAt = performance.now();
    sendHid({ MouseMoveAbs: norm });
  }

  function queueMouseMoveAbs(norm, immediate = false) {
    if (!norm || !grant?.mouse || !active || editing || offlineEditing) return;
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
    if (!grant?.mouse || !active || editing || offlineEditing) return;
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

  // -------------------- Modo Fantasma (Auto-fade 3500 ms) --------------------

  const secondaryElements = new Set();

  function applyGhostIdleClass(idle) {
    ghostIdle = Boolean(idle);
    for (const el of secondaryElements) {
      el.classList.toggle('is-ghost-idle', ghostIdle);
    }
  }

  function clearGhostTimer() {
    if (ghostTimer) {
      clearTimeout(ghostTimer);
      ghostTimer = null;
    }
  }

  function scheduleGhostFade() {
    clearGhostTimer();
    if (!active || editing || offlineEditing || !layout.ghostFade) {
      applyGhostIdleClass(false);
      return;
    }
    ghostTimer = setTimeout(() => {
      ghostTimer = null;
      if (active && !editing && !offlineEditing && layout.ghostFade) {
        applyGhostIdleClass(true);
      }
    }, GHOST_IDLE_MS);
  }

  function wakeGhostUi() {
    applyGhostIdleClass(false);
    scheduleGhostFade();
  }

  function registerSecondaryEl(el) {
    el.classList.add('wt-secondary');
    secondaryElements.add(el);
    el.addEventListener('pointerdown', () => {
      if (layout.ghostFade) wakeGhostUi();
    }, true);
  }

  // -------------------- Construção DOM 16-bit --------------------

  const overlay = document.createElement('div');
  overlay.id = 'wasd-touch-overlay';
  overlay.className = 'wt-overlay';
  overlay.hidden = true;
  overlay.setAttribute('aria-label', 'Controle Híbrido WASD e Mouse por toque');

  const editGrid = document.createElement('div');
  editGrid.className = 'wt-edit-grid';
  editGrid.hidden = true;

  const lookpad = document.createElement('div');
  lookpad.id = 'wt-lookpad';
  lookpad.className = 'wt-lookpad';
  lookpad.setAttribute('aria-label', 'Área de visão e mira por toque');

  const lookHint = document.createElement('span');
  lookHint.className = 'wt-look-hint';
  lookHint.textContent = '🔄 ARRASTE P/ GIRAR CÂMERA';
  lookpad.append(lookHint);

  const widgetLayer = document.createElement('div');
  widgetLayer.className = 'wt-widget-layer';

  // Barra compacta no topo (left: 56px p/ não tampar o ícone do olho)
  const topbar = document.createElement('div');
  topbar.className = 'wt-topbar';
  registerSecondaryEl(topbar);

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

  const camMenuBtn = document.createElement('button');
  camMenuBtn.id = 'wt-cam-menu-btn';
  camMenuBtn.type = 'button';
  camMenuBtn.className = 'wt-top-btn';
  camMenuBtn.textContent = '⚙ Câm ▾';
  camMenuBtn.title = 'Opções de câmera (Inverter X/Y) e botão ⚡ QTE 20 Hz';
  camMenuBtn.setAttribute('aria-expanded', 'false');

  const editLayoutBtn = document.createElement('button');
  editLayoutBtn.id = 'wt-edit-layout-btn';
  editLayoutBtn.type = 'button';
  editLayoutBtn.className = 'wt-top-btn is-edit';
  editLayoutBtn.textContent = '✎ Editar';
  editLayoutBtn.title = 'Mover, redimensionar, remapear teclas, ocultar botões ou trocar preset';

  const exitBtn = document.createElement('button');
  exitBtn.id = 'wt-exit-btn';
  exitBtn.type = 'button';
  exitBtn.className = 'wt-top-btn is-danger';
  exitBtn.textContent = '× Sair';

  const topGroupLeft = document.createElement('div');
  topGroupLeft.className = 'wt-top-group';
  topGroupLeft.append(modeSeg, sprintBtn, sensBtn, camMenuBtn);

  const topGroupRight = document.createElement('div');
  topGroupRight.className = 'wt-top-group';
  topGroupRight.append(editLayoutBtn, exitBtn);

  topbar.append(topGroupLeft, topGroupRight);

  // Menu compacto de Câmera + QTE na barra superior
  const camMenu = document.createElement('div');
  camMenu.id = 'wt-cam-menu';
  camMenu.className = 'wt-cam-menu';
  camMenu.hidden = true;
  camMenu.addEventListener('pointerdown', (e) => e.stopPropagation());

  const camInvXBtn = document.createElement('button');
  camInvXBtn.id = 'wt-cam-invx';
  camInvXBtn.type = 'button';
  camInvXBtn.className = 'wt-ed-btn';
  camInvXBtn.textContent = 'Inv. X';
  camInvXBtn.title = 'Inverter eixo horizontal da câmera 3D';

  const camInvYBtn = document.createElement('button');
  camInvYBtn.id = 'wt-cam-invy';
  camInvYBtn.type = 'button';
  camInvYBtn.className = 'wt-ed-btn';
  camInvYBtn.textContent = 'Inv. Y';
  camInvYBtn.title = 'Inverter eixo vertical da câmera 3D';

  const camQteToggleBtn = document.createElement('button');
  camQteToggleBtn.id = 'wt-cam-qte-toggle';
  camQteToggleBtn.type = 'button';
  camQteToggleBtn.className = 'wt-ed-btn';
  camQteToggleBtn.textContent = '⚡ QTE';
  camQteToggleBtn.title = 'Mostrar ou ocultar botão flutuante QTE Esmagar (20 Hz)';

  const camQteSelect = document.createElement('select');
  camQteSelect.id = 'wt-cam-qte-select';
  camQteSelect.className = 'wt-ed-select';
  camQteSelect.setAttribute('aria-label', 'Tecla alvo do botão QTE 20 Hz');
  for (const t of QTE_TARGETS) {
    const opt = document.createElement('option');
    opt.value = t.code;
    opt.textContent = `QTE: ${t.shortLabel}`;
    camQteSelect.append(opt);
  }

  camMenu.append(camInvXBtn, camInvYBtn, camQteToggleBtn, camQteSelect);

  // -------------------- Dock do Editor de Layout --------------------

  const editorDock = document.createElement('div');
  editorDock.id = 'wt-editor-dock';
  editorDock.className = 'wt-editor-dock';
  editorDock.hidden = true;
  editorDock.addEventListener('pointerdown', (e) => e.stopPropagation());

  const dockRowTop = document.createElement('div');
  dockRowTop.className = 'wt-ed-row';

  const presetGroup = document.createElement('div');
  presetGroup.className = 'wt-ed-group is-wrap';
  const presetLabel = document.createElement('span');
  presetLabel.className = 'wt-ed-lbl';
  presetLabel.textContent = 'Preset:';
  presetGroup.append(presetLabel);

  const presetBtns = new Map();
  for (const preset of Object.values(WASD_PRESETS)) {
    const pb = document.createElement('button');
    pb.type = 'button';
    pb.className = 'wt-ed-btn';
    pb.textContent = preset.shortLabel;
    pb.title = `Preset ${preset.label}`;
    pb.dataset.preset = preset.id;
    pb.addEventListener('click', (e) => {
      e.stopPropagation();
      layout = normalizeWasdLayout(null, preset.id);
      syncCustomWidgetsDom();
      if (!getWidgetConfig(selectedWidgetId)?.visible) {
        selectedWidgetId = WASD_ALL_BUILTIN_IDS.find((id) => layout.widgets[id]?.visible) || 'stick';
      }
      persist();
      applyLayoutToDom();
      refreshAllButtonLabels();
      refreshEditorSelection();
      showToast(`Layout "${preset.label}" aplicado!`);
    });
    presetBtns.set(preset.id, pb);
    presetGroup.append(pb);
  }

  const modeEditSeg = document.createElement('div');
  modeEditSeg.className = 'wt-ed-seg';
  modeEditSeg.setAttribute('role', 'group');
  modeEditSeg.setAttribute('aria-label', 'Seleção individual ou em grupo');

  const edSingleBtn = document.createElement('button');
  edSingleBtn.id = 'wt-ed-mode-single';
  edSingleBtn.type = 'button';
  edSingleBtn.className = 'wt-ed-btn';
  edSingleBtn.textContent = '1 por 1';
  edSingleBtn.title = 'Editar e remapear um botão por vez';
  edSingleBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    groupEditMode = false;
    refreshEditorSelection();
  });

  const edGroupBtn = document.createElement('button');
  edGroupBtn.id = 'wt-ed-mode-group';
  edGroupBtn.type = 'button';
  edGroupBtn.className = 'wt-ed-btn';
  edGroupBtn.textContent = '🔗 Grupo';
  edGroupBtn.title = 'Mover e alinhar conjuntos (Mouse, Ações, Movimento, Esc+Tab…)';
  edGroupBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    groupEditMode = true;
    refreshEditorSelection();
  });

  modeEditSeg.append(edSingleBtn, edGroupBtn);

  const actionsEdGroup = document.createElement('div');
  actionsEdGroup.className = 'wt-ed-group is-wrap';

  const mirrorEdBtn = document.createElement('button');
  mirrorEdBtn.id = 'wt-ed-mirror';
  mirrorEdBtn.type = 'button';
  mirrorEdBtn.className = 'wt-ed-btn is-align';
  mirrorEdBtn.textContent = '⇄ Canhoto';
  mirrorEdBtn.title = 'Espelhar todo o layout horizontalmente (canhoto / destro)';
  mirrorEdBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    layout = mirrorWasdLayout(layout);
    persist();
    applyLayoutToDom();
    refreshEditorSelection();
    showToast('⇄ Layout espelhado (modo canhoto/destro)!');
  });

  const addCustomBtn = document.createElement('button');
  addCustomBtn.id = 'wt-ed-add-custom';
  addCustomBtn.type = 'button';
  addCustomBtn.className = 'wt-ed-btn is-add';
  addCustomBtn.textContent = '+ Tecla';
  addCustomBtn.title = 'Adicionar botão extra customizável (até 8 teclas A–Z, F1–F12, Mouse…)';

  const resetEdBtn = document.createElement('button');
  resetEdBtn.type = 'button';
  resetEdBtn.className = 'wt-ed-btn';
  resetEdBtn.textContent = '↺ Resetar';
  resetEdBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    layout = normalizeWasdLayout(null, layout.preset);
    syncCustomWidgetsDom();
    if (!getWidgetConfig(selectedWidgetId)?.visible) {
      selectedWidgetId = WASD_ALL_BUILTIN_IDS.find((id) => layout.widgets[id]?.visible) || 'stick';
    }
    persist();
    applyLayoutToDom();
    refreshAllButtonLabels();
    refreshEditorSelection();
    showToast('Layout restaurado ao padrão do preset.');
  });

  const saveEdBtn = document.createElement('button');
  saveEdBtn.id = 'wt-editor-save';
  saveEdBtn.type = 'button';
  saveEdBtn.className = 'wt-ed-btn is-save';
  saveEdBtn.textContent = '✓ Salvar';
  saveEdBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (offlineEditing) {
      closeOfflineEditor(true);
    } else {
      setEditing(false);
      showToast('✓ Layout WASD salvo!');
    }
  });

  actionsEdGroup.append(mirrorEdBtn, addCustomBtn, resetEdBtn, saveEdBtn);
  dockRowTop.append(presetGroup, modeEditSeg, actionsEdGroup);

  const dockRowMid = document.createElement('div');
  dockRowMid.className = 'wt-ed-row';

  const selName = document.createElement('span');
  selName.className = 'wt-ed-selected-name';
  selName.textContent = 'Pulo (Espaço)';

  const sizeGroup = document.createElement('div');
  sizeGroup.className = 'wt-ed-group';
  const sizeDownBtn = document.createElement('button');
  sizeDownBtn.type = 'button';
  sizeDownBtn.className = 'wt-ed-btn';
  sizeDownBtn.textContent = '−';
  sizeDownBtn.title = 'Diminuir selecionado';

  const sizeVal = document.createElement('span');
  sizeVal.className = 'wt-ed-val';
  sizeVal.textContent = 'Tam 100%';

  const sizeUpBtn = document.createElement('button');
  sizeUpBtn.type = 'button';
  sizeUpBtn.className = 'wt-ed-btn';
  sizeUpBtn.textContent = '+';
  sizeUpBtn.title = 'Aumentar selecionado';

  const alignGroupBtn = document.createElement('button');
  alignGroupBtn.id = 'wt-ed-align-group';
  alignGroupBtn.type = 'button';
  alignGroupBtn.className = 'wt-ed-btn is-align';
  alignGroupBtn.textContent = '⊞ Alinhar';
  alignGroupBtn.title = 'Alinhar todos os botões deste grupo automaticamente';
  alignGroupBtn.hidden = true;

  const hideSelBtn = document.createElement('button');
  hideSelBtn.type = 'button';
  hideSelBtn.className = 'wt-ed-btn is-warn';
  hideSelBtn.textContent = 'Ocultar';

  const removeCustomBtn = document.createElement('button');
  removeCustomBtn.id = 'wt-ed-remove-custom';
  removeCustomBtn.type = 'button';
  removeCustomBtn.className = 'wt-ed-btn is-warn';
  removeCustomBtn.textContent = '🗑 Remover';
  removeCustomBtn.title = 'Remover este botão customizado';
  removeCustomBtn.hidden = true;

  sizeGroup.append(sizeDownBtn, sizeVal, sizeUpBtn, alignGroupBtn, hideSelBtn, removeCustomBtn);

  const opGroup = document.createElement('div');
  opGroup.className = 'wt-ed-group';
  const opDownBtn = document.createElement('button');
  opDownBtn.type = 'button';
  opDownBtn.className = 'wt-ed-btn';
  opDownBtn.textContent = '−';
  opDownBtn.title = 'Mais transparente';

  const opVal = document.createElement('span');
  opVal.className = 'wt-ed-val';
  opVal.textContent = 'Opac 86%';

  const opUpBtn = document.createElement('button');
  opUpBtn.type = 'button';
  opUpBtn.className = 'wt-ed-btn';
  opUpBtn.textContent = '+';
  opUpBtn.title = 'Mais visível';

  opGroup.append(opDownBtn, opVal, opUpBtn);
  dockRowMid.append(selName, sizeGroup, opGroup);

  // Linha do Inspector de Remapeamento (Feature #9, #10, #17)
  const inspectorRow = document.createElement('div');
  inspectorRow.id = 'wt-ed-inspector';
  inspectorRow.className = 'wt-ed-inspector';
  inspectorRow.hidden = true;

  const keyBindField = document.createElement('label');
  keyBindField.className = 'wt-ed-field';
  const keyBindLbl = document.createElement('span');
  keyBindLbl.className = 'wt-ed-lbl';
  keyBindLbl.textContent = 'Tecla:';
  const keyBindSelect = document.createElement('select');
  keyBindSelect.id = 'wt-ed-key-select';
  keyBindSelect.className = 'wt-ed-select';
  populateKeySelect(keyBindSelect, false);
  keyBindField.append(keyBindLbl, keyBindSelect);

  const labelField = document.createElement('label');
  labelField.className = 'wt-ed-field';
  const labelFieldLbl = document.createElement('span');
  labelFieldLbl.className = 'wt-ed-lbl';
  labelFieldLbl.textContent = 'Rótulo:';
  const labelInput = document.createElement('input');
  labelInput.id = 'wt-ed-label-input';
  labelInput.type = 'text';
  labelInput.maxLength = 8;
  labelInput.className = 'wt-ed-input';
  labelInput.placeholder = 'Ex: Mapa';
  labelField.append(labelFieldLbl, labelInput);

  const fnBindField = document.createElement('label');
  fnBindField.className = 'wt-ed-field';
  const fnBindLbl = document.createElement('span');
  fnBindLbl.className = 'wt-ed-lbl';
  fnBindLbl.textContent = 'FN:';
  const fnBindSelect = document.createElement('select');
  fnBindSelect.id = 'wt-ed-fn-select';
  fnBindSelect.className = 'wt-ed-select';
  populateKeySelect(fnBindSelect, true);
  fnBindField.append(fnBindLbl, fnBindSelect);

  const qteBindField = document.createElement('label');
  qteBindField.className = 'wt-ed-field';
  qteBindField.hidden = true;
  const qteBindLbl = document.createElement('span');
  qteBindLbl.className = 'wt-ed-lbl';
  qteBindLbl.textContent = 'Alvo QTE (20 Hz):';
  const qteBindSelect = document.createElement('select');
  qteBindSelect.id = 'wt-ed-qte-select';
  qteBindSelect.className = 'wt-ed-select';
  for (const t of QTE_TARGETS) {
    const opt = document.createElement('option');
    opt.value = t.code;
    opt.textContent = t.label;
    qteBindSelect.append(opt);
  }
  qteBindField.append(qteBindLbl, qteBindSelect);

  for (const ctrl of [keyBindSelect, labelInput, fnBindSelect, qteBindSelect]) {
    ctrl.addEventListener('keydown', (e) => e.stopPropagation());
    ctrl.addEventListener('keyup', (e) => e.stopPropagation());
  }

  inspectorRow.append(keyBindField, labelField, fnBindField, qteBindField);

  // Linha de opções globais do perfil (Stick Flutuante, Fantasma, Inv. X, Inv. Y)
  const optsRow = document.createElement('div');
  optsRow.className = 'wt-ed-opts-row';

  const edFloatStickBtn = document.createElement('button');
  edFloatStickBtn.id = 'wt-ed-floating-stick';
  edFloatStickBtn.type = 'button';
  edFloatStickBtn.className = 'wt-ed-btn';
  edFloatStickBtn.textContent = '🕹 Stick Flutuante';
  edFloatStickBtn.title = 'Analógico nasce sob o polegar esquerdo ao tocar a área livre';

  const edGhostBtn = document.createElement('button');
  edGhostBtn.id = 'wt-ed-ghost-fade';
  edGhostBtn.type = 'button';
  edGhostBtn.className = 'wt-ed-btn';
  edGhostBtn.textContent = '👻 Fantasma';
  edGhostBtn.title = 'Suaviza botões secundários (Esc, Tab, Hotbar, barra) após 3,5 s sem toque';

  const edInvXBtn = document.createElement('button');
  edInvXBtn.id = 'wt-ed-invx';
  edInvXBtn.type = 'button';
  edInvXBtn.className = 'wt-ed-btn';
  edInvXBtn.textContent = 'Inv. X';
  edInvXBtn.title = 'Inverter eixo X da câmera 3D';

  const edInvYBtn = document.createElement('button');
  edInvYBtn.id = 'wt-ed-invy';
  edInvYBtn.type = 'button';
  edInvYBtn.className = 'wt-ed-btn';
  edInvYBtn.textContent = 'Inv. Y';
  edInvYBtn.title = 'Inverter eixo Y da câmera 3D';

  optsRow.append(edFloatStickBtn, edGhostBtn, edInvXBtn, edInvYBtn);

  const hiddenRow = document.createElement('div');
  hiddenRow.className = 'wt-ed-hidden-row';
  hiddenRow.hidden = true;

  editorDock.append(dockRowTop, dockRowMid, inspectorRow, optsRow, hiddenRow);

  // -------------------- Fábrica de Widgets Posicionáveis --------------------

  const widgetEls = new Map(); // id -> { wrap, btnEl?, grantType: 'keyboard'|'mouse' }

  function registerWidget(id, contentEl, grantType, btnEl = null) {
    const wrap = document.createElement('div');
    wrap.className = `wt-widget is-w-${id.toLowerCase()}`;
    wrap.dataset.widgetId = id;
    wrap.append(contentEl);

    if (SECONDARY_WIDGET_IDS.has(id)) {
      registerSecondaryEl(wrap);
    }

    wrap.addEventListener('pointerdown', (e) => {
      if (!editing) return;
      e.preventDefault();
      e.stopPropagation();
      selectedWidgetId = id;
      const rect = overlay.getBoundingClientRect();
      const dragIds = activeEditIds().filter((k) => {
        const c = getWidgetConfig(k);
        return c && (c.visible || k === id);
      });
      const startPositions = {};
      for (const k of dragIds) {
        const c = getWidgetConfig(k);
        if (c) startPositions[k] = { x: c.x, y: c.y };
      }
      editDrag = {
        id,
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        startPositions,
        rect,
      };
      wrap.setPointerCapture?.(e.pointerId);
      wrap.classList.add('is-dragging-edit');
      refreshEditorSelection();
    }, true);

    wrap.addEventListener('pointermove', (e) => {
      if (!editing || !editDrag || editDrag.id !== id || editDrag.pointerId !== e.pointerId) return;
      e.preventDefault();
      e.stopPropagation();
      const dxPct = ((e.clientX - editDrag.startX) / Math.max(1, editDrag.rect.width)) * 100;
      const dyPct = ((e.clientY - editDrag.startY) / Math.max(1, editDrag.rect.height)) * 100;
      const next = applyWasdGroupDrag(editDrag.startPositions, dxPct, dyPct);
      for (const [k, pos] of Object.entries(next)) {
        const c = getWidgetConfig(k);
        if (!c) continue;
        c.x = pos.x;
        c.y = pos.y;
        applySingleWidgetStyle(k);
      }
    }, true);

    function finishEditDrag(e) {
      if (!editDrag || editDrag.id !== id || editDrag.pointerId !== e.pointerId) return;
      editDrag = null;
      wrap.classList.remove('is-dragging-edit');
      persist();
    }

    wrap.addEventListener('pointerup', finishEditDrag, true);
    wrap.addEventListener('lostpointercapture', finishEditDrag, true);
    wrap.addEventListener('pointercancel', finishEditDrag, true);

    widgetLayer.append(wrap);
    widgetEls.set(id, { wrap, btnEl, grantType });
    return wrap;
  }

  // 1. Analógico Virtual WASD + Pílula Auto-Walk
  const stickContainer = document.createElement('div');
  stickContainer.className = 'wt-stick-container';

  const autoWalkPill = document.createElement('button');
  autoWalkPill.id = 'wt-autowalk-pill';
  autoWalkPill.type = 'button';
  autoWalkPill.className = 'wt-autowalk-pill';
  autoWalkPill.textContent = '🔒 Andar';
  autoWalkPill.hidden = true;
  autoWalkPill.setAttribute('aria-label', 'Travar andar automático (Auto-Walk)');

  const stickBase = document.createElement('div');
  stickBase.className = 'wt-stick-base';
  stickBase.setAttribute('aria-label', 'Analógico virtual WASD');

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
  stickContainer.append(autoWalkPill, stickBase);
  const stickWrap = registerWidget('stick', stickContainer, 'keyboard');

  // 2. Fábrica unificada para botões remapeáveis (teclado OU mouse, com suporte a FN!)
  function createRemappableBtn(widgetId, cls) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = cls;
    btn.dataset.widgetId = widgetId;

    btn.addEventListener('pointerdown', (e) => {
      if (!active || editing || offlineEditing) return;
      e.preventDefault();
      e.stopPropagation();
      const cfg = getWidgetConfig(widgetId);
      if (!cfg) return;
      const targetCode = (isFnActive() && cfg.fnCode) ? cfg.fnCode : cfg.code;
      const action = resolveActionFromCode(targetCode);
      if (!action) return;

      btn.setPointerCapture?.(e.pointerId);
      if (action.kind === 'mouse') {
        mouseBtnPointers.set(e.pointerId, { button: action.button, btnEl: btn });
        btn.classList.add('is-pressed');
        vibrate(10);
        syncCombinedMouseButtons();
      } else {
        buttonKeyPointers.set(e.pointerId, { keyId: action.keyId, btnEl: btn });
        btn.classList.add('is-pressed');
        vibrate(8);
        syncCombinedKeys();
      }
    });

    function releaseBtnPointer(e) {
      let changedKey = false;
      let changedMouse = false;
      const kEntry = buttonKeyPointers.get(e.pointerId);
      if (kEntry && kEntry.btnEl === btn) {
        buttonKeyPointers.delete(e.pointerId);
        changedKey = true;
      }
      const mEntry = mouseBtnPointers.get(e.pointerId);
      if (mEntry && mEntry.btnEl === btn) {
        mouseBtnPointers.delete(e.pointerId);
        changedMouse = true;
      }
      if (!changedKey && !changedMouse) return;
      const stillHeld = [...buttonKeyPointers.values()].some((p) => p.btnEl === btn)
        || [...mouseBtnPointers.values()].some((p) => p.btnEl === btn);
      if (!stillHeld) btn.classList.remove('is-pressed');
      if (changedKey) syncCombinedKeys();
      if (changedMouse) syncCombinedMouseButtons();
    }

    btn.addEventListener('pointerup', releaseBtnPointer);
    btn.addEventListener('lostpointercapture', releaseBtnPointer);
    btn.addEventListener('pointercancel', (e) => {
      e.stopPropagation();
      releaseAll();
    });

    return btn;
  }

  // Registro dos botões remapeáveis base
  const BUILTIN_BTN_CLASSES = {
    Space: 'wt-key-btn is-space',
    Left: 'wt-mouse-btn is-fire',
    Right: 'wt-mouse-btn is-aim',
    E: 'wt-key-btn is-act is-cyan',
    Shift: 'wt-key-btn',
    Ctrl: 'wt-key-btn',
    Q: 'wt-key-btn is-act',
    R: 'wt-key-btn is-act',
    F: 'wt-key-btn is-act',
    Esc: 'wt-key-btn is-mini',
    Tab: 'wt-key-btn is-mini',
  };

  for (const [id, cls] of Object.entries(BUILTIN_BTN_CLASSES)) {
    const btn = createRemappableBtn(id, cls);
    const defaultKind = KEY_CHOICE_MAP.get(DEFAULT_WIDGET_BINDINGS[id].code)?.kind === 'mouse'
      ? 'mouse'
      : 'keyboard';
    registerWidget(id, btn, defaultKind, btn);
  }

  // Hotbar 1-5 (com camada FN -> 6-0!)
  const hotbarWrap = document.createElement('div');
  hotbarWrap.className = 'wt-hotbar';
  hotbarWrap.setAttribute('role', 'group');
  hotbarWrap.setAttribute('aria-label', 'Atalhos 1 a 5 (ou 6 a 0 com FN)');
  const hotbarBtns = [];
  for (let i = 0; i < HOTBAR_KEYS.length; i++) {
    const baseDigit = HOTBAR_KEYS[i];
    const fnDigit = HOTBAR_FN_KEYS[i];
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'wt-hot-btn';
    b.textContent = baseDigit;
    b.dataset.baseDigit = baseDigit;
    b.dataset.fnDigit = fnDigit;
    b.setAttribute('aria-label', `Atalho ${baseDigit}`);

    b.addEventListener('pointerdown', (e) => {
      if (!active || editing || offlineEditing) return;
      e.preventDefault();
      e.stopPropagation();
      const digit = isFnActive() ? fnDigit : baseDigit;
      b.setPointerCapture?.(e.pointerId);
      buttonKeyPointers.set(e.pointerId, { keyId: digit, btnEl: b });
      b.classList.add('is-pressed');
      activeHotbar = digit;
      refreshHotbarUi();
      vibrate(8);
      syncCombinedKeys();
    });

    function releaseHotPointer(e) {
      const entry = buttonKeyPointers.get(e.pointerId);
      if (!entry || entry.btnEl !== b) return;
      buttonKeyPointers.delete(e.pointerId);
      const stillHeld = [...buttonKeyPointers.values()].some((p) => p.btnEl === b);
      if (!stillHeld) b.classList.remove('is-pressed');
      syncCombinedKeys();
    }

    b.addEventListener('pointerup', releaseHotPointer);
    b.addEventListener('lostpointercapture', releaseHotPointer);
    b.addEventListener('pointercancel', (e) => {
      e.stopPropagation();
      releaseAll();
    });

    hotbarBtns.push({ btn: b, baseDigit, fnDigit });
    hotbarWrap.append(b);
  }
  registerWidget('hotbar', hotbarWrap, 'keyboard');

  // Roda do mouse (▲ / ▼)
  const wheelWrap = document.createElement('div');
  wheelWrap.className = 'wt-wheel';

  const wheelUpBtn = document.createElement('button');
  wheelUpBtn.type = 'button';
  wheelUpBtn.className = 'wt-wheel-btn';
  wheelUpBtn.textContent = '▲';
  wheelUpBtn.title = 'Roda do mouse para cima';
  wheelUpBtn.setAttribute('aria-label', 'Rolar roda do mouse para cima');
  wheelUpBtn.addEventListener('pointerdown', (e) => {
    if (editing || offlineEditing) return;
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
    if (editing || offlineEditing) return;
    e.preventDefault();
    e.stopPropagation();
    sendWheel(-120);
  });

  wheelWrap.append(wheelUpBtn, wheelDownBtn);
  registerWidget('wheel', wheelWrap, 'mouse');

  // Tecla FN (Camada Extra / Segunda Página — segurar ou duplo-toque trava)
  const fnBtn = document.createElement('button');
  fnBtn.id = 'wt-fn-btn';
  fnBtn.type = 'button';
  fnBtn.className = 'wt-key-btn is-fn';
  fnBtn.textContent = 'FN';
  fnBtn.title = 'Segure (ou dê 2 toques p/ travar) para ativar hotbar 6–0 e teclas secundárias';
  fnBtn.setAttribute('aria-label', 'Camada extra FN');

  fnBtn.addEventListener('pointerdown', (e) => {
    if (!active || editing || offlineEditing) return;
    e.preventDefault();
    e.stopPropagation();
    const now = performance.now();
    if (fnLocked) {
      fnLocked = false;
      fnHeld = false;
      fnPointerId = null;
      lastFnTapAt = 0;
      refreshAllButtonLabels();
      vibrate(8);
      return;
    }
    if (now - lastFnTapAt < 320) {
      fnLocked = true;
      fnHeld = false;
      fnPointerId = null;
      lastFnTapAt = 0;
      refreshAllButtonLabels();
      vibrate(14);
      showToast('FN travado · segunda camada ativa (toque em FN p/ soltar)');
      return;
    }
    fnBtn.setPointerCapture?.(e.pointerId);
    fnPointerId = e.pointerId;
    fnHeld = true;
    lastFnTapAt = now;
    refreshAllButtonLabels();
    vibrate(8);
  });

  function releaseFnPointer(e) {
    if (fnPointerId !== e.pointerId) return;
    fnPointerId = null;
    fnHeld = false;
    refreshAllButtonLabels();
  }
  fnBtn.addEventListener('pointerup', releaseFnPointer);
  fnBtn.addEventListener('lostpointercapture', releaseFnPointer);
  fnBtn.addEventListener('pointercancel', () => {
    fnPointerId = null;
    fnHeld = false;
    refreshAllButtonLabels();
  });
  registerWidget('fn', fnBtn, 'keyboard', fnBtn);

  // Botão Flutuante "⚡ QTE Esmagar" (20 Hz)
  const qteBtn = document.createElement('button');
  qteBtn.id = 'wt-qte-btn';
  qteBtn.type = 'button';
  qteBtn.className = 'wt-key-btn is-qte';
  qteBtn.textContent = '⚡ QTE · E';
  qteBtn.title = 'Segure para esmagar a tecla alvo a 20 Hz (liga 25ms / solta 25ms)';
  qteBtn.setAttribute('aria-label', 'Botão QTE Esmagar 20 Hz');

  function stopQte() {
    if (qteTimer) {
      clearInterval(qteTimer);
      qteTimer = null;
    }
    const wasActive = qteHeld || qtePulseHigh;
    qteHeld = false;
    qtePointerId = null;
    qtePulseHigh = false;
    qteBtn.classList.remove('is-pressed', 'is-pulsing');
    if (wasActive) {
      syncCombinedKeys();
      syncCombinedMouseButtons();
    }
  }

  qteBtn.addEventListener('pointerdown', (e) => {
    if (!active || editing || offlineEditing) return;
    e.preventDefault();
    e.stopPropagation();
    const act = resolveActionFromCode(layout.qteTarget);
    if (!act) return;
    if (act.kind === 'mouse' && !grant?.mouse) return;
    if (act.kind === 'key' && !grant?.keyboard) return;

    stopQte();
    qteBtn.setPointerCapture?.(e.pointerId);
    qteHeld = true;
    qtePointerId = e.pointerId;
    qtePulseHigh = true;
    qteBtn.classList.add('is-pressed', 'is-pulsing');
    vibrate(10);
    syncCombinedKeys();
    syncCombinedMouseButtons();

    qteTimer = setInterval(() => {
      if (!qteHeld || !active || editing || offlineEditing) {
        stopQte();
        return;
      }
      qtePulseHigh = !qtePulseHigh;
      syncCombinedKeys();
      syncCombinedMouseButtons();
    }, QTE_HALF_PERIOD_MS);
  });

  function endQtePointer(e) {
    if (qtePointerId !== e.pointerId) return;
    stopQte();
  }
  qteBtn.addEventListener('pointerup', endQtePointer);
  qteBtn.addEventListener('lostpointercapture', endQtePointer);
  qteBtn.addEventListener('pointercancel', (e) => {
    e.stopPropagation();
    stopQte();
  });

  registerWidget('qte', qteBtn, 'keyboard', qteBtn);

  // Monta / sincroniza botões customizados (custom_1..custom_8)
  function syncCustomWidgetsDom() {
    const activeIds = new Set(layout.customButtons.map((b) => b.id));
    for (const [id, entry] of [...widgetEls.entries()]) {
      if (isCustomId(id) && !activeIds.has(id)) {
        entry.wrap.remove();
        widgetEls.delete(id);
      }
    }
    for (const cfg of layout.customButtons) {
      if (!widgetEls.has(cfg.id)) {
        const btn = createRemappableBtn(cfg.id, 'wt-key-btn is-custom');
        const kind = KEY_CHOICE_MAP.get(cfg.code)?.kind === 'mouse' ? 'mouse' : 'keyboard';
        registerWidget(cfg.id, btn, kind, btn);
      }
    }
  }

  syncCustomWidgetsDom();

  overlay.append(lookpad, editGrid, widgetLayer, camMenu, editorDock, topbar);
  if (stage) {
    stage.append(overlay);
  }

  // -------------------- Labels Dinâmicos & Camada FN --------------------

  function refreshSingleButtonLabel(id) {
    const entry = widgetEls.get(id);
    if (!entry?.btnEl) return;
    if (id === 'qte') {
      const target = QTE_TARGETS.find((t) => t.code === layout.qteTarget) || QTE_TARGETS[0];
      entry.btnEl.textContent = `⚡ QTE · ${target.shortLabel}`;
      entry.grantType = target.code === 'MouseLeft' ? 'mouse' : 'keyboard';
      return;
    }
    if (id === 'fn') {
      const activeFn = isFnActive();
      entry.btnEl.textContent = fnLocked ? 'FN 🔒' : 'FN';
      entry.btnEl.classList.toggle('is-pressed', fnHeld);
      entry.btnEl.classList.toggle('is-fn-locked', fnLocked);
      entry.btnEl.setAttribute('aria-pressed', String(activeFn));
      return;
    }
    if (!isRemappableId(id)) return;
    const cfg = getWidgetConfig(id);
    if (!cfg) return;
    const fnOn = isFnActive() && Boolean(cfg.fnCode);
    const activeCode = fnOn ? cfg.fnCode : cfg.code;
    entry.btnEl.textContent = fnOn ? shortLabelForCode(cfg.fnCode) : cfg.label;
    entry.btnEl.classList.toggle('is-fn-layer', fnOn);
    entry.btnEl.setAttribute('aria-label', `Botão ${cfg.label} (${shortLabelForCode(activeCode)})`);
    entry.grantType = KEY_CHOICE_MAP.get(activeCode)?.kind === 'mouse' ? 'mouse' : 'keyboard';
  }

  function refreshAllButtonLabels() {
    const fnOn = isFnActive();
    for (const id of widgetEls.keys()) {
      refreshSingleButtonLabel(id);
    }
    hotbarWrap.classList.toggle('is-fn-layer', fnOn);
    for (const { btn, baseDigit, fnDigit } of hotbarBtns) {
      const shown = fnOn ? fnDigit : baseDigit;
      btn.textContent = shown;
      btn.setAttribute('aria-label', `Atalho ${shown}`);
    }
    refreshHotbarUi();
    refreshGrantClasses();
  }

  function refreshGrantClasses() {
    const hasKb = Boolean(grant?.keyboard) || offlineEditing;
    const hasMouse = Boolean(grant?.mouse) || offlineEditing;
    lookpad.classList.toggle('is-no-grant', !hasMouse);
    for (const { wrap, grantType } of widgetEls.values()) {
      const ok = grantType === 'mouse' ? hasMouse : hasKb;
      wrap.classList.toggle('is-no-grant', !ok);
    }
  }

  // -------------------- Aplicação de Layout & Ações do Editor --------------------

  function applySingleWidgetStyle(id) {
    const entry = widgetEls.get(id);
    const cfg = getWidgetConfig(id);
    if (!entry || !cfg) return;
    entry.wrap.hidden = !cfg.visible;
    entry.wrap.style.left = `${cfg.x}%`;
    entry.wrap.style.top = `${cfg.y}%`;
    entry.wrap.style.transform = `translate(-50%, -50%) scale(${cfg.scale})`;
  }

  function applyLayoutToDom() {
    widgetLayer.style.setProperty('--wt-opacity', String(layout.opacity));
    for (const id of WASD_ALL_BUILTIN_IDS) {
      applySingleWidgetStyle(id);
    }
    for (const cfg of layout.customButtons) {
      applySingleWidgetStyle(cfg.id);
    }
  }

  function activeEditIds() {
    if (!groupEditMode || isCustomId(selectedWidgetId)) return [selectedWidgetId];
    const grp = wasdGroupFor(selectedWidgetId);
    return grp ? [...grp.items] : [selectedWidgetId];
  }

  function labelForWidget(id) {
    if (isCustomId(id)) {
      const cfg = getWidgetConfig(id);
      return cfg ? `Custom: ${cfg.label} (${shortLabelForCode(cfg.code)})` : id;
    }
    const cfg = getWidgetConfig(id);
    if (REMAPPABLE_BUILTIN_IDS.has(id) && cfg) {
      return `${WIDGET_LABELS[id] || id} → ${shortLabelForCode(cfg.code)}`;
    }
    return WIDGET_LABELS[id] || id;
  }

  function refreshEditorSelection() {
    const members = new Set(activeEditIds());
    const isMulti = groupEditMode && members.size > 1;
    for (const [id, entry] of widgetEls.entries()) {
      entry.wrap.classList.toggle('is-selected-widget', editing && id === selectedWidgetId);
      entry.wrap.classList.toggle('is-group-member', editing && isMulti && members.has(id) && id !== selectedWidgetId);
    }
    refreshEditorDock();
  }

  function refreshEditorDock() {
    editorDock.hidden = !editing;
    editGrid.hidden = !editing;
    overlay.classList.toggle('is-editing', editing);
    editLayoutBtn.setAttribute('aria-pressed', String(editing));
    editLayoutBtn.textContent = editing ? '✓ Pronto' : '✎ Editar';
    if (!editing) return;

    edSingleBtn.setAttribute('aria-pressed', String(!groupEditMode));
    edGroupBtn.setAttribute('aria-pressed', String(groupEditMode));
    for (const [pid, btn] of presetBtns.entries()) {
      btn.setAttribute('aria-pressed', String(layout.preset === pid));
    }

    const customCount = layout.customButtons.length;
    addCustomBtn.disabled = customCount >= MAX_CUSTOM_WASD_BUTTONS;
    addCustomBtn.textContent = customCount > 0
      ? `+ Tecla (${customCount}/${MAX_CUSTOM_WASD_BUTTONS})`
      : '+ Tecla';

    edFloatStickBtn.setAttribute('aria-pressed', String(layout.floatingStick));
    edGhostBtn.setAttribute('aria-pressed', String(layout.ghostFade));
    edInvXBtn.setAttribute('aria-pressed', String(layout.invertX));
    edInvYBtn.setAttribute('aria-pressed', String(layout.invertY));

    const grp = groupEditMode && !isCustomId(selectedWidgetId) ? wasdGroupFor(selectedWidgetId) : null;
    const members = activeEditIds();
    const visibleMembers = members.filter((id) => getWidgetConfig(id)?.visible);
    const isMulti = groupEditMode && members.length > 1;
    const selCfg = getWidgetConfig(selectedWidgetId);
    const selIsCustom = isCustomId(selectedWidgetId);

    selName.textContent = isMulti && grp
      ? `🔗 ${grp.label}`
      : labelForWidget(selectedWidgetId);
    sizeVal.textContent = `Tam ${Math.round((selCfg?.scale || 1) * 100)}%`;
    opVal.textContent = `Opac ${Math.round(layout.opacity * 100)}%`;
    alignGroupBtn.hidden = !(isMulti && visibleMembers.length >= 2);

    hideSelBtn.hidden = selIsCustom;
    removeCustomBtn.hidden = !selIsCustom;
    hideSelBtn.disabled = members.includes('stick');
    hideSelBtn.textContent = isMulti ? 'Ocultar grupo' : 'Ocultar';
    hideSelBtn.title = members.includes('stick')
      ? 'O analógico WASD fica sempre visível'
      : isMulti ? 'Ocultar todos os botões deste grupo' : 'Ocultar este botão da tela';

    // Inspector de remapeamento (somente no modo 1 por 1)
    const showKeyInspector = !groupEditMode && isRemappableId(selectedWidgetId) && Boolean(selCfg);
    const showQteInspector = !groupEditMode && selectedWidgetId === 'qte';
    inspectorRow.hidden = !(showKeyInspector || showQteInspector);
    keyBindField.hidden = !showKeyInspector;
    labelField.hidden = !showKeyInspector;
    fnBindField.hidden = !showKeyInspector;
    qteBindField.hidden = !showQteInspector;

    if (showKeyInspector && selCfg) {
      keyBindSelect.value = selCfg.code;
      if (document.activeElement !== labelInput) {
        labelInput.value = selCfg.label;
      }
      fnBindSelect.value = selCfg.fnCode || '';
    }
    if (showQteInspector) {
      qteBindSelect.value = layout.qteTarget;
    }

    hiddenRow.replaceChildren();
    const hiddenIds = WASD_ALL_BUILTIN_IDS.filter((id) => !layout.widgets[id]?.visible);
    hiddenRow.hidden = hiddenIds.length === 0;
    if (hiddenIds.length > 0) {
      const lbl = document.createElement('span');
      lbl.className = 'wt-ed-lbl';
      lbl.textContent = 'Ocultos (+ adicionar):';
      hiddenRow.append(lbl);
      for (const hid of hiddenIds) {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'wt-ed-chip';
        chip.textContent = `+ ${WIDGET_LABELS[hid] || hid}`;
        chip.addEventListener('click', (e) => {
          e.stopPropagation();
          layout.widgets[hid].visible = true;
          selectedWidgetId = hid;
          persist();
          applyLayoutToDom();
          refreshAllButtonLabels();
          refreshEditorSelection();
        });
        hiddenRow.append(chip);
      }
    }
  }

  // Eventos do Inspector de Remapeamento & Custom Buttons
  keyBindSelect.addEventListener('change', (e) => {
    e.stopPropagation();
    const cfg = getWidgetConfig(selectedWidgetId);
    if (!cfg || !isRemappableId(selectedWidgetId)) return;
    const prevShort = shortLabelForCode(cfg.code);
    const nextCode = keyBindSelect.value;
    if (!isValidWasdCode(nextCode)) return;
    cfg.code = nextCode;
    // Se o rótulo era o padrão anterior (ou curto automático), acompanha a nova tecla
    if (!cfg.label || cfg.label === prevShort || cfg.label === DEFAULT_WIDGET_BINDINGS[selectedWidgetId]?.label) {
      cfg.label = shortLabelForCode(nextCode);
      labelInput.value = cfg.label;
    }
    persist();
    refreshSingleButtonLabel(selectedWidgetId);
    refreshGrantClasses();
    refreshEditorDock();
  });

  labelInput.addEventListener('input', (e) => {
    e.stopPropagation();
    const cfg = getWidgetConfig(selectedWidgetId);
    if (!cfg || !isRemappableId(selectedWidgetId)) return;
    cfg.label = sanitizeLabel(labelInput.value, shortLabelForCode(cfg.code));
    persist();
    refreshSingleButtonLabel(selectedWidgetId);
    selName.textContent = labelForWidget(selectedWidgetId);
  });

  fnBindSelect.addEventListener('change', (e) => {
    e.stopPropagation();
    const cfg = getWidgetConfig(selectedWidgetId);
    if (!cfg || !isRemappableId(selectedWidgetId)) return;
    cfg.fnCode = isValidWasdCode(fnBindSelect.value) ? fnBindSelect.value : '';
    persist();
    refreshSingleButtonLabel(selectedWidgetId);
  });

  qteBindSelect.addEventListener('change', (e) => {
    e.stopPropagation();
    layout.qteTarget = normalizeQteTarget(qteBindSelect.value);
    camQteSelect.value = layout.qteTarget;
    persist();
    refreshSingleButtonLabel('qte');
    refreshGrantClasses();
  });

  addCustomBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (layout.customButtons.length >= MAX_CUSTOM_WASD_BUTTONS) {
      showToast(`Limite de ${MAX_CUSTOM_WASD_BUTTONS} botões extras atingido.`);
      return;
    }
    const usedIds = new Set(layout.customButtons.map((b) => b.id));
    const nextId = WASD_CUSTOM_IDS.find((cid) => !usedIds.has(cid));
    if (!nextId) return;

    const usedCodes = new Set(layout.customButtons.map((b) => b.code));
    const starterPool = ['KeyG', 'KeyC', 'KeyV', 'KeyX', 'KeyZ', 'KeyI', 'KeyM', 'KeyB'];
    const starterCode = starterPool.find((c) => !usedCodes.has(c)) || 'KeyG';
    const idx = layout.customButtons.length;
    const x = snapCoord(46 + (idx % 4) * 9, 8, 92, 54);
    const y = snapCoord(44 + Math.floor(idx / 4) * 14, 18, 86, 48);

    const newBtn = {
      id: nextId,
      x,
      y,
      scale: 0.96,
      code: starterCode,
      label: shortLabelForCode(starterCode),
      fnCode: '',
      visible: true,
    };
    layout.customButtons.push(newBtn);
    syncCustomWidgetsDom();
    groupEditMode = false;
    selectedWidgetId = nextId;
    persist();
    applyLayoutToDom();
    refreshAllButtonLabels();
    refreshEditorSelection();
    showToast(`+ Botão "${newBtn.label}" adicionado! Remapeie ou troque o rótulo no painel.`);
  });

  removeCustomBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!isCustomId(selectedWidgetId)) return;
    const idx = layout.customButtons.findIndex((b) => b.id === selectedWidgetId);
    if (idx < 0) return;
    const [removed] = layout.customButtons.splice(idx, 1);
    syncCustomWidgetsDom();
    selectedWidgetId = WASD_ALL_BUILTIN_IDS.find((id) => layout.widgets[id]?.visible) || 'stick';
    persist();
    applyLayoutToDom();
    refreshEditorSelection();
    showToast(`🗑 Botão "${removed.label}" removido.`);
  });

  function toggleFloatingStick() {
    layout.floatingStick = !layout.floatingStick;
    persist();
    refreshEditorDock();
    showToast(layout.floatingStick
      ? '🕹 Stick Flutuante ativo: toque na área livre à esquerda para mover.'
      : 'Analógico WASD fixado na posição do layout.');
  }

  function toggleGhostFade() {
    layout.ghostFade = !layout.ghostFade;
    persist();
    scheduleGhostFade();
    refreshEditorDock();
    showToast(layout.ghostFade
      ? '👻 Modo Fantasma ativo: botões secundários suavizam após 3,5 s.'
      : 'Modo Fantasma desativado.');
  }

  function toggleInvertX() {
    layout.invertX = !layout.invertX;
    persist();
    refreshCamMenuUi();
    refreshEditorDock();
    showToast(layout.invertX ? 'Eixo X da câmera invertido.' : 'Eixo X da câmera normal.');
  }

  function toggleInvertY() {
    layout.invertY = !layout.invertY;
    persist();
    refreshCamMenuUi();
    refreshEditorDock();
    showToast(layout.invertY ? 'Eixo Y da câmera invertido.' : 'Eixo Y da câmera normal.');
  }

  edFloatStickBtn.addEventListener('click', (e) => { e.stopPropagation(); toggleFloatingStick(); });
  edGhostBtn.addEventListener('click', (e) => { e.stopPropagation(); toggleGhostFade(); });
  edInvXBtn.addEventListener('click', (e) => { e.stopPropagation(); toggleInvertX(); });
  edInvYBtn.addEventListener('click', (e) => { e.stopPropagation(); toggleInvertY(); });

  camInvXBtn.addEventListener('click', (e) => { e.stopPropagation(); toggleInvertX(); });
  camInvYBtn.addEventListener('click', (e) => { e.stopPropagation(); toggleInvertY(); });
  camQteToggleBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    layout.widgets.qte.visible = !layout.widgets.qte.visible;
    if (!layout.widgets.qte.visible) stopQte();
    persist();
    applySingleWidgetStyle('qte');
    refreshSingleButtonLabel('qte');
    refreshCamMenuUi();
    if (editing) refreshEditorDock();
    showToast(layout.widgets.qte.visible
      ? '⚡ Botão QTE 20 Hz visível na tela!'
      : 'Botão QTE ocultado.');
  });
  camQteSelect.addEventListener('change', (e) => {
    e.stopPropagation();
    layout.qteTarget = normalizeQteTarget(camQteSelect.value);
    qteBindSelect.value = layout.qteTarget;
    persist();
    refreshSingleButtonLabel('qte');
    refreshGrantClasses();
  });

  sizeDownBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    for (const id of activeEditIds()) {
      const cfg = getWidgetConfig(id);
      if (!cfg) continue;
      cfg.scale = Math.round(clampNum(cfg.scale - 0.1, 0.6, 1.6, cfg.scale) * 20) / 20;
      applySingleWidgetStyle(id);
    }
    persist();
    refreshEditorDock();
  });

  sizeUpBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    for (const id of activeEditIds()) {
      const cfg = getWidgetConfig(id);
      if (!cfg) continue;
      cfg.scale = Math.round(clampNum(cfg.scale + 0.1, 0.6, 1.6, cfg.scale) * 20) / 20;
      applySingleWidgetStyle(id);
    }
    persist();
    refreshEditorDock();
  });

  alignGroupBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const grp = wasdGroupFor(selectedWidgetId);
    if (!grp) return;
    if (alignWasdGroup(layout.widgets, grp)) {
      persist();
      applyLayoutToDom();
      refreshEditorSelection();
      showToast(`⊞ Grupo "${grp.label}" alinhado!`);
    }
  });

  hideSelBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const ids = activeEditIds();
    if (ids.includes('stick')) return;
    for (const id of ids) {
      if (layout.widgets[id]) layout.widgets[id].visible = false;
    }
    selectedWidgetId = WASD_ALL_BUILTIN_IDS.find((id) => layout.widgets[id]?.visible) || 'stick';
    persist();
    applyLayoutToDom();
    refreshEditorSelection();
  });

  opDownBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    layout.opacity = Math.round(clampNum(layout.opacity - 0.1, 0.3, 1.0, layout.opacity) * 100) / 100;
    persist();
    applyLayoutToDom();
    refreshEditorDock();
  });

  opUpBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    layout.opacity = Math.round(clampNum(layout.opacity + 0.1, 0.3, 1.0, layout.opacity) * 100) / 100;
    persist();
    applyLayoutToDom();
    refreshEditorDock();
  });

  function setEditing(on) {
    const next = Boolean(on);
    if (!next && offlineEditing) {
      closeOfflineEditor(true);
      return;
    }
    if (editing === next) return;
    if (next) {
      camMenuOpen = false;
      releaseAll();
      if (!getWidgetConfig(selectedWidgetId)?.visible) {
        selectedWidgetId = WASD_ALL_BUILTIN_IDS.find((id) => layout.widgets[id]?.visible) || 'stick';
      }
    } else {
      editDrag = null;
      persist();
    }
    editing = next;
    refreshCamMenuUi();
    refreshEditorSelection();
    scheduleGhostFade();
  }

  // -------------------- Trava Auto-Walk & Analógico WASD (Fixo + Flutuante) --------------------

  function clearAutoWalkGrace() {
    if (autoWalkGraceTimer) {
      clearTimeout(autoWalkGraceTimer);
      autoWalkGraceTimer = null;
    }
  }

  function refreshAutoWalkUi() {
    if (editing || offlineEditing || !active) {
      autoWalkPill.hidden = true;
      autoWalkPill.classList.remove('is-locked', 'is-armed', 'is-hover-lock');
      return;
    }
    if (autoWalkActive) {
      autoWalkPill.hidden = false;
      autoWalkPill.textContent = '🔒 Andando ×';
      autoWalkPill.classList.add('is-locked');
      autoWalkPill.classList.remove('is-armed', 'is-hover-lock');
      dirLabels.W.classList.add('is-lit');
      stickBase.classList.toggle('is-sprinting', autoSprint);
      return;
    }
    autoWalkPill.classList.remove('is-locked');
    autoWalkPill.textContent = '🔒 Andar';
    autoWalkPill.hidden = !autoWalkArmed;
    autoWalkPill.classList.toggle('is-armed', autoWalkArmed);
  }

  function setAutoWalk(on) {
    const next = Boolean(on && active && !editing && !offlineEditing);
    clearAutoWalkGrace();
    if (autoWalkActive === next) {
      refreshAutoWalkUi();
      return;
    }
    autoWalkActive = next;
    if (!next) {
      autoWalkArmed = false;
      if (!stickPointer) resetStickVisual();
    }
    refreshAutoWalkUi();
    syncCombinedKeys();
    if (autoWalkActive) {
      vibrate(14);
      showToast('🔒 Auto-Walk ativado! Toque no analógico ou no cadeado para parar.');
    }
  }

  autoWalkPill.addEventListener('pointerdown', (e) => {
    if (!active || editing || offlineEditing) return;
    e.preventDefault();
    e.stopPropagation();
    setAutoWalk(!autoWalkActive);
  });

  function renderStickVisual(nx, ny, state) {
    const maxOffset = Math.max(24, (stickBase.clientWidth || 124) * 0.36);
    const mag = Math.hypot(nx, ny);
    const scale = mag > 1 ? 1 / mag : 1;
    const kx = nx * scale * maxOffset;
    const ky = ny * scale * maxOffset;
    stickKnob.style.transform = `translate3d(${kx.toFixed(1)}px, ${ky.toFixed(1)}px, 0)`;

    dirLabels.W.classList.toggle('is-lit', state.W || autoWalkActive);
    dirLabels.A.classList.toggle('is-lit', state.A);
    dirLabels.S.classList.toggle('is-lit', state.S);
    dirLabels.D.classList.toggle('is-lit', state.D);
    stickBase.classList.toggle('is-sprinting', (state.Shift || autoWalkActive) && autoSprint);
  }

  function resetStickVisual() {
    stickBase.classList.remove('is-floating', 'is-sprinting');
    stickWrap.classList.remove('is-dynamic-origin');
    applySingleWidgetStyle('stick');
    stickKnob.style.transform = 'translate3d(0px, 0px, 0)';
    for (const lbl of Object.values(dirLabels)) {
      lbl.classList.remove('is-lit');
    }
    if (autoWalkActive) {
      dirLabels.W.classList.add('is-lit');
      stickBase.classList.toggle('is-sprinting', autoSprint);
    }
  }

  function moveFloatingStickCenter(cx, cy) {
    const rect = overlay.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const pctX = clampNum(((cx - rect.left) / rect.width) * 100, 9, 44, layout.widgets.stick.x);
    const pctY = clampNum(((cy - rect.top) / rect.height) * 100, 22, 88, layout.widgets.stick.y);
    stickWrap.style.left = `${pctX.toFixed(2)}%`;
    stickWrap.style.top = `${pctY.toFixed(2)}%`;
    if (stickPointer) {
      stickPointer.cx = rect.left + (pctX / 100) * rect.width;
      stickPointer.cy = rect.top + (pctY / 100) * rect.height;
    }
  }

  function updateStickFromPoint(clientX, clientY) {
    if (!stickPointer) return;
    let dx = clientX - stickPointer.cx;
    let dy = clientY - stickPointer.cy;

    // Acompanhamento suave quando o modo Stick Flutuante está ativo
    if (stickPointer.isDynamic) {
      const dist = Math.hypot(dx, dy);
      const followLimit = stickPointer.maxR * 1.22;
      if (dist > followLimit && dist > 1) {
        const pull = (dist - followLimit) * 0.35;
        moveFloatingStickCenter(
          stickPointer.cx + (dx / dist) * pull,
          stickPointer.cy + (dy / dist) * pull,
        );
        dx = clientX - stickPointer.cx;
        dy = clientY - stickPointer.cy;
      }
    }

    const nx = dx / stickPointer.maxR;
    const ny = dy / stickPointer.maxR;
    const next = stickVectorToWasd(nx, ny, {
      deadzone: 0.22,
      sprintThreshold: autoSprint ? 0.86 : Infinity,
    });
    stickKeys = next;
    renderStickVisual(nx, ny, next);

    // Mostra pílula 🔒 Andar ao empurrar o analógico totalmente para frente (ny < -0.78)
    const forwardFull = ny < -0.78;
    if (forwardFull !== autoWalkArmed && !autoWalkActive) {
      clearAutoWalkGrace();
      autoWalkArmed = forwardFull;
      refreshAutoWalkUi();
    }
    if (autoWalkArmed && !autoWalkActive) {
      const pr = autoWalkPill.getBoundingClientRect();
      const pad = 16;
      const overPill = clientX >= pr.left - pad && clientX <= pr.right + pad
        && clientY >= pr.top - pad && clientY <= pr.bottom + pad;
      stickPointer.hoverAutoWalk = overPill;
      autoWalkPill.classList.toggle('is-hover-lock', overPill);
    }

    syncCombinedKeys();
  }

  function startStickAt(pointerId, clientX, clientY, captureEl, isDynamic) {
    if (autoWalkActive) setAutoWalk(false);
    clearAutoWalkGrace();
    autoWalkArmed = false;
    captureEl.setPointerCapture?.(pointerId);

    const rect = stickBase.getBoundingClientRect();
    const half = Math.max(40, rect.width / 2);
    const maxR = Math.max(34, half * 0.82);

    stickBase.classList.add('is-floating');
    if (isDynamic) {
      stickWrap.classList.add('is-dynamic-origin');
      stickPointer = {
        id: pointerId,
        cx: clientX,
        cy: clientY,
        maxR,
        isDynamic: true,
        hoverAutoWalk: false,
      };
      moveFloatingStickCenter(clientX, clientY);
    } else {
      stickPointer = {
        id: pointerId,
        cx: rect.left + rect.width / 2,
        cy: rect.top + rect.height / 2,
        maxR,
        isDynamic: false,
        hoverAutoWalk: false,
      };
    }
    updateStickFromPoint(clientX, clientY);
  }

  stickBase.addEventListener('pointerdown', (e) => {
    if (!active || editing || offlineEditing || stickPointer) return;
    e.preventDefault();
    e.stopPropagation();
    startStickAt(e.pointerId, e.clientX, e.clientY, stickBase, false);
  });

  stickBase.addEventListener('pointermove', (e) => {
    if (!stickPointer || stickPointer.id !== e.pointerId || stickPointer.isDynamic) return;
    e.preventDefault();
    updateStickFromPoint(e.clientX, e.clientY);
  });

  function endStickPointer(e) {
    if (!stickPointer || stickPointer.id !== e.pointerId) return;
    const shouldLockWalk = Boolean(stickPointer.hoverAutoWalk && autoWalkArmed);
    const wasArmed = autoWalkArmed;
    stickPointer = null;
    stickKeys = { W: false, A: false, S: false, D: false, Shift: false };
    resetStickVisual();

    if (shouldLockWalk) {
      setAutoWalk(true);
      return;
    }

    if (wasArmed && !autoWalkActive) {
      autoWalkPill.classList.remove('is-hover-lock');
      clearAutoWalkGrace();
      // Pequena janela de 650 ms para tocar na pílula logo após soltar o polegar
      autoWalkGraceTimer = setTimeout(() => {
        autoWalkGraceTimer = null;
        if (!stickPointer && !autoWalkActive) {
          autoWalkArmed = false;
          refreshAutoWalkUi();
        }
      }, 650);
    } else {
      autoWalkArmed = false;
      refreshAutoWalkUi();
    }
    syncCombinedKeys();
  }

  stickBase.addEventListener('pointerup', endStickPointer);
  stickBase.addEventListener('lostpointercapture', endStickPointer);
  stickBase.addEventListener('pointercancel', (e) => {
    e.stopPropagation();
    releaseAll();
  });

  // -------------------- Lógica do Lookpad (Câmera 3D + Inventário + Stick Flutuante) --------------------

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
    if (!active || editing || offlineEditing) return;
    if (camMenuOpen) {
      camMenuOpen = false;
      refreshCamMenuUi();
    }

    // Stick Flutuante Dinâmico: toque na área livre à esquerda nasce sob o polegar!
    if (layout.floatingStick && !stickPointer && mode !== 'inventory') {
      const ovRect = overlay.getBoundingClientRect();
      const relX = e.clientX - ovRect.left;
      const relY = e.clientY - ovRect.top;
      if (ovRect.width > 0 && relX <= ovRect.width * 0.45 && relY > 48) {
        e.preventDefault();
        e.stopPropagation();
        startStickAt(e.pointerId, e.clientX, e.clientY, lookpad, true);
        return;
      }
    }

    if (lookPointer) return;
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
    if (stickPointer && stickPointer.isDynamic && stickPointer.id === e.pointerId) {
      e.preventDefault();
      updateStickFromPoint(e.clientX, e.clientY);
      return;
    }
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
        const raw = computeTrackpadDelta(dxPx, dyPx, dtMs, sens);
        const delta = applyCameraInvert(raw.dx, raw.dy, layout.invertX, layout.invertY);
        if (delta.dx !== 0 || delta.dy !== 0) {
          queueMouseMoveRel(delta.dx, delta.dy);
        }
      }
      return;
    }

    if (mode === 'camera') {
      if (!grant?.mouse) return;
      const sens = WASD_SENSITIVITIES[sensIdx]?.value || 1.35;
      const raw = computeTrackpadDelta(dxPx, dyPx, dtMs, sens);
      const delta = applyCameraInvert(raw.dx, raw.dy, layout.invertX, layout.invertY);
      if (delta.dx !== 0 || delta.dy !== 0) {
        queueMouseMoveRel(delta.dx, delta.dy);
      }
      return;
    }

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
    if (stickPointer && stickPointer.isDynamic && stickPointer.id === e.pointerId) {
      endStickPointer(e);
      return;
    }
    if (!lookPointer || lookPointer.id !== e.pointerId) return;
    const lp = lookPointer;
    lookPointer = null;

    if (mode === 'orbit') {
      flushMouseMoveRel();
      if (lp.orbitDragging) syncCombinedMouseButtons();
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

  function refreshCamMenuUi() {
    camMenu.hidden = !camMenuOpen || editing || !active;
    camMenuBtn.setAttribute('aria-expanded', String(!camMenu.hidden));
    camMenuBtn.setAttribute('aria-pressed', String(!camMenu.hidden || layout.invertX || layout.invertY));
    camInvXBtn.setAttribute('aria-pressed', String(layout.invertX));
    camInvYBtn.setAttribute('aria-pressed', String(layout.invertY));
    camQteToggleBtn.setAttribute('aria-pressed', String(Boolean(layout.widgets.qte?.visible)));
    camQteSelect.value = layout.qteTarget;
  }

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
    persist();
    refreshUi();
    flashLookHint();
    showToast(
      mode === 'orbit'
        ? '🔄 Modo Órbita (Roblox): arraste a tela para girar a câmera 3D!'
        : mode === 'camera'
          ? '🎯 Modo FPS: arraste a tela para mirar livremente (Shift-Lock / 1ª pessoa).'
          : '🖱 Modo Toque: toque direto na tela para menus e inventário.',
    );
  }

  orbitModeBtn.addEventListener('click', (e) => { e.stopPropagation(); setMode('orbit'); });
  camModeBtn.addEventListener('click', (e) => { e.stopPropagation(); setMode('camera'); });
  invModeBtn.addEventListener('click', (e) => { e.stopPropagation(); setMode('inventory'); });

  sprintBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    autoSprint = !autoSprint;
    persist();
    refreshUi();
    if (!autoSprint && (stickKeys.Shift || autoWalkActive)) {
      stickKeys = { ...stickKeys, Shift: false };
      stickBase.classList.remove('is-sprinting');
      syncCombinedKeys();
    }
    showToast(autoSprint ? '🏃 Auto-Sprint ativado na borda dourada do analógico.' : 'Auto-Sprint desativado.');
  });

  sensBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    sensIdx = (sensIdx + 1) % WASD_SENSITIVITIES.length;
    persist();
    refreshUi();
    showToast(`Sensibilidade da câmera: ${WASD_SENSITIVITIES[sensIdx].label}`);
  });

  camMenuBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    camMenuOpen = !camMenuOpen;
    refreshCamMenuUi();
  });

  editLayoutBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (offlineEditing) {
      closeOfflineEditor(true);
      return;
    }
    setEditing(!editing);
    if (editing) {
      showToast('✎ Modo Editor: arraste botões, remapeie teclas, use + Tecla ou escolha um preset!');
    } else {
      showToast('✓ Layout WASD salvo!');
    }
  });

  exitBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (offlineEditing) {
      closeOfflineEditor(true);
    } else {
      setActive(false);
    }
  });

  // -------------------- Editor Offline (Feature #19) --------------------

  function openOfflineEditor() {
    if (offlineEditing) {
      refreshUi();
      return true;
    }
    releaseAll();
    camMenuOpen = false;
    offlineEditing = true;
    active = true;
    editing = true;

    const sr = stage?.getBoundingClientRect?.();
    const stageVisible = Boolean(stage && stage.isConnected && sr && sr.width >= 160 && sr.height >= 100);
    if (!stageVisible && document.body) {
      offlineBackdrop = document.createElement('div');
      offlineBackdrop.id = 'wt-offline-backdrop';
      offlineBackdrop.className = 'wt-offline-backdrop';
      offlineBackdrop.setAttribute('role', 'dialog');
      offlineBackdrop.setAttribute('aria-label', 'Editor Offline do Controle WASD');

      const previewStage = document.createElement('div');
      previewStage.className = 'wt-offline-stage';

      const watermark = document.createElement('span');
      watermark.className = 'wt-offline-watermark';
      watermark.textContent = 'PRÉVIA 16:9 · EDITOR OFFLINE WASD';

      previewStage.append(watermark, overlay);
      offlineBackdrop.append(previewStage);
      document.body.append(offlineBackdrop);
    }

    overlay.classList.add('is-offline-editor');
    if (!getWidgetConfig(selectedWidgetId)?.visible) {
      selectedWidgetId = WASD_ALL_BUILTIN_IDS.find((id) => layout.widgets[id]?.visible) || 'stick';
    }
    refreshUi();
    showToast('✎ Editor Offline WASD aberto! Tudo fica salvo automaticamente.');
    return true;
  }

  function closeOfflineEditor(notifySave = false) {
    if (!offlineEditing) return;
    persist();
    offlineEditing = false;
    editing = false;
    active = false;
    editDrag = null;
    overlay.classList.remove('is-offline-editor');
    if (offlineBackdrop) {
      if (stage) stage.append(overlay);
      offlineBackdrop.remove();
      offlineBackdrop = null;
    }
    refreshUi();
    if (notifySave) {
      showToast('✓ Layout WASD salvo para sua próxima partida!');
    }
  }

  // -------------------- Fail-Safe Total & UI Sync --------------------

  function releaseAll() {
    if (relFlushTimer) { clearTimeout(relFlushTimer); relFlushTimer = null; }
    if (absFlushTimer) { clearTimeout(absFlushTimer); absFlushTimer = null; }
    accumRelDx = 0;
    accumRelDy = 0;
    pendingAbsNorm = null;

    clearAutoWalkGrace();
    autoWalkActive = false;
    autoWalkArmed = false;
    refreshAutoWalkUi();

    if (qteTimer) { clearInterval(qteTimer); qteTimer = null; }
    qteHeld = false;
    qtePointerId = null;
    qtePulseHigh = false;
    qteBtn.classList.remove('is-pressed', 'is-pulsing');

    fnHeld = false;
    fnLocked = false;
    fnPointerId = null;

    stickPointer = null;
    lookPointer = null;
    stickKeys = { W: false, A: false, S: false, D: false, Shift: false };
    resetStickVisual();

    for (const { btnEl } of buttonKeyPointers.values()) btnEl.classList.remove('is-pressed');
    buttonKeyPointers.clear();

    for (const { btnEl } of mouseBtnPointers.values()) btnEl.classList.remove('is-pressed');
    mouseBtnPointers.clear();

    for (const keyId of [...transmittedKeys]) sendKeyEdge(keyId, false);
    transmittedKeys.clear();

    for (const btn of [...transmittedMouse]) sendMouseButtonEdge(btn, false);
    transmittedMouse.clear();

    refreshAllButtonLabels();
    getClient?.()?.releaseAllInputs?.();
  }

  function refreshHotbarUi() {
    for (const { btn, baseDigit, fnDigit } of hotbarBtns) {
      const shown = isFnActive() ? fnDigit : baseDigit;
      btn.classList.toggle('is-selected', shown === activeHotbar);
    }
  }

  function refreshUi() {
    overlay.hidden = !active;
    if (!active) {
      clearGhostTimer();
      applyGhostIdleClass(false);
      camMenu.hidden = true;
      return;
    }

    orbitModeBtn.setAttribute('aria-pressed', String(mode === 'orbit'));
    camModeBtn.setAttribute('aria-pressed', String(mode === 'camera'));
    invModeBtn.setAttribute('aria-pressed', String(mode === 'inventory'));
    sprintBtn.setAttribute('aria-pressed', String(autoSprint));
    sensBtn.textContent = `Sens: ${WASD_SENSITIVITIES[sensIdx].label}`;

    overlay.classList.toggle('is-inventory', mode === 'inventory');
    stickBase.classList.toggle('has-autosprint', autoSprint);
    lookHint.textContent = offlineEditing
      ? '✎ PRÉVIA 16:9 · ARRASTE OS BOTÕES'
      : mode === 'orbit'
        ? '🔄 ARRASTE P/ GIRAR CÂMERA'
        : mode === 'camera'
          ? '🎯 ARRASTE P/ OLHAR'
          : '🖱 TOQUE P/ CLICAR';

    syncCustomWidgetsDom();
    applyLayoutToDom();
    refreshAllButtonLabels();
    refreshAutoWalkUi();
    refreshCamMenuUi();
    refreshEditorSelection();
    scheduleGhostFade();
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
    if (offlineEditing) {
      closeOfflineEditor(false);
    }
    if (want && !canUse) {
      showToast('Peça ao Host permissão de Teclado/Mouse para usar o Controle WASD.', true);
      if (active) {
        editing = false;
        active = false;
        camMenuOpen = false;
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
      editing = false;
      camMenuOpen = false;
      releaseAll();
    }
    active = want;
    refreshUi();
    onActiveChanged?.(active);
    if (active) {
      flashLookHint();
      showToast('🎮 WASD ativo! Toque em "✎ Editar" para mover, remapear teclas ou trocar preset.');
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

    if (offlineEditing) {
      refreshGrantClasses();
      return;
    }

    if (!grant) {
      editing = false;
      camMenuOpen = false;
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
    if (lostMouse || lostKeyboard) releaseAll();
    refreshUi();
  }

  function reset() {
    grant = null;
    camMenuOpen = false;
    if (offlineEditing) {
      closeOfflineEditor(false);
    }
    editing = false;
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
    if (lookHintTimer) { clearTimeout(lookHintTimer); lookHintTimer = null; }
    clearGhostTimer();
    clearAutoWalkGrace();
    if (offlineEditing) {
      closeOfflineEditor(false);
    }
    editing = false;
    releaseAll();
    overlay.removeEventListener('pointercancel', onOverlayPointerCancel);
    window.removeEventListener('blur', onBlurOrHide);
    window.removeEventListener('pagehide', onBlurOrHide);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    overlay.remove();
  }

  function getProfileSnapshot() {
    return {
      layoutPreset: layout.preset || 'roblox',
      sensitivity: WASD_SENSITIVITIES[sensIdx]?.id || 'normal',
      sensIdx,
      invertX: Boolean(layout.invertX),
      invertY: Boolean(layout.invertY),
      mode,
      autoSprint: Boolean(autoSprint),
    };
  }

  function applyProfileSnapshot(snap) {
    if (!snap || typeof snap !== 'object') return getProfileSnapshot();
    let changed = false;
    if (typeof snap.layoutPreset === 'string' && Object.hasOwn(WASD_PRESETS, snap.layoutPreset)) {
      if (layout.preset !== snap.layoutPreset) {
        layout = normalizeWasdLayout(null, snap.layoutPreset);
        changed = true;
      }
    }
    if (typeof snap.invertX === 'boolean' && layout.invertX !== snap.invertX) {
      layout = { ...layout, invertX: snap.invertX };
      changed = true;
    }
    if (typeof snap.invertY === 'boolean' && layout.invertY !== snap.invertY) {
      layout = { ...layout, invertY: snap.invertY };
      changed = true;
    }
    if (snap.sensitivity !== undefined || Number.isInteger(snap.sensIdx)) {
      let nextIdx = sensIdx;
      if (Number.isInteger(snap.sensIdx) && snap.sensIdx >= 0 && snap.sensIdx < WASD_SENSITIVITIES.length) {
        nextIdx = snap.sensIdx;
      } else if (typeof snap.sensitivity === 'string') {
        const found = WASD_SENSITIVITIES.findIndex((s) => s.id === snap.sensitivity.toLowerCase());
        if (found >= 0) nextIdx = found;
      } else if (Number.isFinite(Number(snap.sensitivity))) {
        const num = Number(snap.sensitivity);
        if (Number.isInteger(num) && num >= 0 && num < WASD_SENSITIVITIES.length) {
          nextIdx = num;
        } else {
          let bestIdx = 1;
          let bestDiff = Infinity;
          WASD_SENSITIVITIES.forEach((s, i) => {
            const d = Math.abs(s.value - num);
            if (d < bestDiff) { bestDiff = d; bestIdx = i; }
          });
          nextIdx = bestIdx;
        }
      }
      if (nextIdx !== sensIdx) {
        sensIdx = nextIdx;
        changed = true;
      }
    }
    if (typeof snap.mode === 'string') {
      const nextMode = normalizeWasdMode(snap.mode);
      if (nextMode !== mode) {
        mode = nextMode;
        changed = true;
      }
    }
    if (typeof snap.autoSprint === 'boolean' && autoSprint !== snap.autoSprint) {
      autoSprint = snap.autoSprint;
      changed = true;
    }
    if (changed) {
      persist();
      refreshUi();
    }
    return getProfileSnapshot();
  }

  refreshUi();

  return {
    isActive: () => active,
    isEditing: () => editing,
    isOfflineEditing: () => offlineEditing,
    setEditing,
    openOfflineEditor,
    releaseAll,
    getProfileSnapshot,
    applyProfileSnapshot,
    setGroupEditMode(on) {
      groupEditMode = Boolean(on);
      refreshEditorSelection();
    },
    setInputGrant,
    setActive,
    reset,
    destroy,
  };
}
