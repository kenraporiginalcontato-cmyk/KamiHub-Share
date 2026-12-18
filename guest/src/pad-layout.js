// Posições relativas ao campo de jogo. Retrato e paisagem têm composições
// próprias. Atribuição, tamanho e resposta do controle acompanham o perfil.
import { computeGamepadStateFromActions } from './pad-mapping.js?v=141';

export const PRESETS = { full: 'Completo', gba: 'GBA', ps2: 'PS2', fight: 'Luta' };
export const PROFILE_STORE = 'kamihub.guest.touch.v1';
export const BUTTONS = {
  a: 'A', b: 'B', x: 'X', y: 'Y', lb: 'LB', rb: 'RB', lt: 'LT', rt: 'RT',
  l3: 'L3', r3: 'R3', back: 'Select', start: 'Start',
  dpad_up: '↑', dpad_down: '↓', dpad_left: '←', dpad_right: '→',
};
export const STICKS = { ls: 'Analógico esquerdo', rs: 'Analógico direito', dpad: 'Direcional' };
const ps2 = { a: '×', b: '○', x: '□', y: '△', lb: 'L1', rb: 'R1', lt: 'L2', rt: 'R2' };
const gba = { lb: 'L', rb: 'R' };
const controlLabels = { ls: 'E', rs: 'D', dpad: 'D-pad' };

export function faceLabel(preset, action) {
  if (action.startsWith('ls_') || action.startsWith('rs_')) return ACTIONS[action];
  const custom = preset === 'ps2' ? ps2 : preset === 'gba' ? gba : {};
  return custom[action] || BUTTONS[action] || controlLabels[action];
}

export function controlName(preset, action) {
  if (STICKS[action]) return STICKS[action];
  for (const [id, name] of Object.entries({ ls: 'Analógico E', rs: 'Analógico D', dpad: 'Direcional' })) {
    if (action.startsWith(id + '_')) return name + ' ' + BUTTONS[action.replace(id, 'dpad')];
  }
  const label = faceLabel(preset, action);
  return label === BUTTONS[action] ? label : label + ' (' + BUTTONS[action] + ')';
}

export const ACTIONS = {
  ...BUTTONS,
  ls_up: 'E ↑', ls_down: 'E ↓', ls_left: 'E ←', ls_right: 'E →',
  rs_up: 'D ↑', rs_down: 'D ↓', rs_left: 'D ←', rs_right: 'D →',
};

// [x paisagem, y paisagem, x retrato, y retrato] em porcentagem.
const defaults = {
  ls: [10, 48, 21, 36], rs: [73, 75, 79, 71], dpad: [27, 75, 21, 69],
  a: [89, 65, 79, 50], b: [95, 49, 93, 37],
  x: [83, 49, 65, 37], y: [89, 33, 79, 24],
  lt: [6, 11, 12, 9], lb: [17, 11, 33, 9],
  rt: [94, 11, 88, 9], rb: [83, 11, 67, 9],
  l3: [10, 87, 14, 91], r3: [90, 87, 86, 91],
  back: [44, 85, 38, 91], start: [56, 85, 62, 91],
};
const gbaLayout = {
  dpad: [15, 61, 21, 49], a: [90, 51, 86, 43], b: [80, 65, 66, 56],
  lb: [9, 16, 15, 12], rb: [91, 16, 85, 12],
};
const fightLayout = {
  ls: [12, 60, 21, 38], dpad: [29, 76, 20, 71],
  x: [75, 50, 62, 41], y: [84, 45, 79, 38],
  a: [75, 73, 62, 58], b: [84, 68, 79, 55],
  rb: [93, 40, 90, 23], rt: [93, 63, 90, 70],
  lb: [7, 14, 12, 10], lt: [19, 14, 33, 10],
};

export function createProfile(preset) {
  const extra = preset === 'gba' ? gbaLayout : preset === 'fight' ? fightLayout : {};
  const items = {};
  for (const [id, fallback] of Object.entries(defaults)) {
    const [x, y, px, py] = extra[id] || fallback;
    const hiddenGba = preset === 'gba' && !(id in extra) && !['start', 'back'].includes(id);
    const hiddenFight = preset === 'fight' && ['rs', 'l3', 'r3'].includes(id);
    items[id] = {
      action: id, shown: !hiddenGba && !hiddenFight,
      wide: { x, y }, tall: { x: px, y: py },
      scale: preset === 'gba' && ['a', 'b', 'dpad'].includes(id) ? 125 : 100,
      opacity: 76,
    };
    if (STICKS[id]) Object.assign(items[id], { deadzone: 12, gain: 100, flipY: false });
  }
  return { preset, name: PRESETS[preset], touch: true, kind: preset === 'ps2' ? 'ds4' : 'xbox360', items };
}

export const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const number = (value, fallback, min, max) => Number.isFinite(value) ? clamp(value, min, max) : fallback;
export const profileName = value => typeof value === 'string'
  ? value.trim().replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 26) : '';

export function loadProfiles(data) {
  const profiles = {};
  const customIds = Object.keys(data?.profiles || {}).filter(key => /^custom-[0-9a-f]{1,32}$/.test(key)).slice(0, 12);
  for (const id of [...Object.keys(PRESETS), ...customIds]) {
    const input = data?.profiles?.[id];
    const preset = Object.hasOwn(PRESETS, id) ? id : input?.preset;
    if (typeof preset !== 'string' || !Object.hasOwn(PRESETS, preset)) continue;
    const profile = createProfile(preset);
    if (id !== preset) profile.name = profileName(input.name) || 'Meu jogo';
    profile.touch = input?.touch !== false;
    if (['xbox360', 'ds4'].includes(input?.kind)) profile.kind = input.kind;
    for (const [key, item] of Object.entries(profile.items)) {
      const source = input?.items?.[key];
      if (!source) continue;
      const targets = STICKS[key] ? STICKS : ACTIONS;
      if (typeof source.action === 'string' && Object.hasOwn(targets, source.action)) item.action = source.action;
      if (typeof source.shown === 'boolean') item.shown = source.shown;
      item.scale = number(source.scale, item.scale, 60, 180);
      item.opacity = number(source.opacity, item.opacity, 15, 100);
      for (const mode of ['tall', 'wide']) {
        for (const axis of ['x', 'y']) item[mode][axis] = number(source[mode]?.[axis], item[mode][axis], 0, 100);
      }
      if (STICKS[key]) {
        item.deadzone = number(source.deadzone, item.deadzone, 0, 45);
        item.gain = number(source.gain, item.gain, 50, 175);
        item.flipY = source.flipY === true;
      }
    }
    profiles[id] = profile;
  }
  const active = typeof data?.active === 'string' && Object.hasOwn(profiles, data.active) ? data.active : 'full';
  return { active, profiles };
}

// O editor e a tela de jogo compartilham a mesma escala e os limites de cada controle.
export function controlBox(id, item, orientation, width, height) {
  const tall = orientation === 'tall';
  const unit = Math.min(width / (tall ? 9.7 : 16), height / (tall ? 9.6 : 7.4), 86);
  const size = unit * item.scale / 100;
  const stick = Boolean(STICKS[id]);
  const horizontal = ['lt', 'rt', 'lb', 'rb', 'back', 'start'].includes(id);
  const w = Math.min(width, size * (stick ? 2.68 : horizontal ? 1.68 : 1.1));
  const h = Math.min(height, size * (stick ? 2.68 : horizontal ? 0.96 : 1.1));
  const x = clamp(width * item[orientation].x / 100, w / 2, width - w / 2);
  const y = clamp(height * item[orientation].y / 100, h / 2, height - h / 2);
  return { x, y, w, h, unit };
}

export function stickMotion(item, dx, dy) {
  const length = Math.hypot(dx, dy);
  const deadzone = item.deadzone / 100;
  if (length <= deadzone) return { x: 0, y: 0 };
  const factor = clamp((length - deadzone) / (1 - deadzone) * item.gain / 100, 0, 1) / length;
  return { x: dx * factor, y: (item.flipY ? dy : -dy) * factor };
}

export function touchesToState(touches) {
  const pressed = new Set();
  const axes = [];
  for (const { action, x, y } of touches) {
    if (action === 'dpad') {
      // Habilita movimentos diagonais com um dedo.
      if (Math.abs(x) > .26) pressed.add(x > 0 ? 'dpad_right' : 'dpad_left');
      if (Math.abs(y) > .26) pressed.add(y > 0 ? 'dpad_up' : 'dpad_down');
    } else if (action === 'ls' || action === 'rs') {
      axes.push({ key: action[0], x, y });
    } else {
      pressed.add(action);
    }
  }
  const state = computeGamepadStateFromActions(pressed);
  for (const { key, x, y } of axes) {
    if (Math.abs(x * 32767) > Math.abs(state[key + 'x'])) state[key + 'x'] = Math.round(x * 32767);
    if (Math.abs(y * 32767) > Math.abs(state[key + 'y'])) state[key + 'y'] = Math.round(y * 32767);
  }
  return state;
}
