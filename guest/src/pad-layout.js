// Posições relativas ao campo de jogo. Retrato e paisagem têm composições
// próprias. Atribuição, tamanho e resposta do controle acompanham o perfil.
import { computeGamepadStateFromActions } from './pad-mapping.js?v=153';

export const PRESETS = { full: 'Completo', gba: 'GBA', ps2: 'PS2', fight: 'Luta' };
export const PROFILE_STORE = 'kamihub.guest.touch.v1';

// Grupos lógicos de botões para mover, redimensionar e alinhar em conjunto no Editor.
export const PAD_GROUPS = Object.freeze({
  face: Object.freeze({ id: 'face', label: 'A / B / X / Y', ps2Label: '× / ○ / □ / △', items: Object.freeze(['a', 'b', 'x', 'y']), mode: 'translate' }),
  triggers: Object.freeze({ id: 'triggers', label: 'LT + RT (L2 / R2)', ps2Label: 'L2 + R2', items: Object.freeze(['lt', 'rt']), mode: 'mirror' }),
  bumpers: Object.freeze({ id: 'bumpers', label: 'LB + RB (L1 / R1)', ps2Label: 'L1 + R1', items: Object.freeze(['lb', 'rb']), mode: 'mirror' }),
  menu: Object.freeze({ id: 'menu', label: 'Select + Start', ps2Label: 'Share + Options', items: Object.freeze(['back', 'start']), mode: 'translate' }),
  stickClicks: Object.freeze({ id: 'stickClicks', label: 'L3 + R3', ps2Label: 'L3 + R3', items: Object.freeze(['l3', 'r3']), mode: 'mirror' }),
  sticks: Object.freeze({ id: 'sticks', label: 'Analógicos E + D', ps2Label: 'Analógicos E + D', items: Object.freeze(['ls', 'rs']), mode: 'mirror' }),
  dpad: Object.freeze({ id: 'dpad', label: 'Direcional', ps2Label: 'Direcional', items: Object.freeze(['dpad']), mode: 'translate' }),
});

export function padGroupFor(id) {
  for (const group of Object.values(PAD_GROUPS)) {
    if (group.items.includes(id)) return group;
  }
  return null;
}

export function padGroupLabel(group, kind = 'xbox360') {
  if (!group) return '';
  return kind === 'ds4' ? group.ps2Label : group.label;
}

/**
 * Calcula novas posições percentuais para um grupo de botões a partir de um snapshot inicial,
 * preservando alinhamento rígido (cluster) ou simetria esquerda/direita (pares L/R).
 */
export function applyPadGroupDrag(startPositions, primaryId, dxPct, dyPct, mode = 'translate') {
  const entries = Object.entries(startPositions);
  if (!entries.length) return {};
  const result = {};

  if (mode === 'mirror' && entries.length === 2) {
    const primary = startPositions[primaryId];
    const otherEntry = entries.find(([k]) => k !== primaryId);
    if (primary && otherEntry) {
      const [otherId, other] = otherEntry;
      // Limita dy para ambos e dx espelhado para nenhum cruzar 0..100
      let loY = -Infinity, hiY = Infinity;
      for (const [, pos] of entries) {
        loY = Math.max(loY, -pos.y);
        hiY = Math.min(hiY, 100 - pos.y);
      }
      const cdy = clamp(dyPct, loY, hiY);
      const loX = Math.max(-primary.x, other.x - 100);
      const hiX = Math.min(100 - primary.x, other.x);
      const cdx = clamp(dxPct, loX, hiX);
      result[primaryId] = { x: clamp(primary.x + cdx, 0, 100), y: clamp(primary.y + cdy, 0, 100) };
      result[otherId] = { x: clamp(other.x - cdx, 0, 100), y: clamp(other.y + cdy, 0, 100) };
      return result;
    }
  }

  // Modo cluster rígido: limita o deslocamento comum para que nenhum botão esmague na borda
  let minDx = -Infinity, maxDx = Infinity, minDy = -Infinity, maxDy = Infinity;
  for (const [, pos] of entries) {
    minDx = Math.max(minDx, -pos.x);
    maxDx = Math.min(maxDx, 100 - pos.x);
    minDy = Math.max(minDy, -pos.y);
    maxDy = Math.min(maxDy, 100 - pos.y);
  }
  const cdx = clamp(dxPct, minDx, maxDx);
  const cdy = clamp(dyPct, minDy, maxDy);
  for (const [id, pos] of entries) {
    result[id] = { x: clamp(pos.x + cdx, 0, 100), y: clamp(pos.y + cdy, 0, 100) };
  }
  return result;
}

/**
 * Alinha os botões visíveis do grupo no eixo/geometria ideal em torno do centro atual.
 */
export function alignPadGroup(items, group, orientation) {
  if (!group) return false;
  const visible = group.items.filter(id => items[id]?.shown);
  if (visible.length < 2) return false;

  if (group.id === 'face' && visible.length === 4) {
    const cx = visible.reduce((s, id) => s + items[id][orientation].x, 0) / 4;
    const cy = visible.reduce((s, id) => s + items[id][orientation].y, 0) / 4;
    const rx = orientation === 'tall' ? 14 : 6;
    const ry = orientation === 'tall' ? 13 : 16;
    const bx = clamp(cx, rx + 4, 96 - rx);
    const by = clamp(cy, ry + 4, 96 - ry);
    items.a[orientation] = { x: bx, y: clamp(by + ry, 0, 100) };
    items.y[orientation] = { x: bx, y: clamp(by - ry, 0, 100) };
    items.x[orientation] = { x: clamp(bx - rx, 0, 100), y: by };
    items.b[orientation] = { x: clamp(bx + rx, 0, 100), y: by };
    return true;
  }

  if (group.mode === 'mirror' && visible.length === 2) {
    const [leftId, rightId] = visible;
    const avgY = clamp((items[leftId][orientation].y + items[rightId][orientation].y) / 2, 0, 100);
    const distFromEdge = clamp((items[leftId][orientation].x + (100 - items[rightId][orientation].x)) / 2, 4, 46);
    items[leftId][orientation] = { x: distFromEdge, y: avgY };
    items[rightId][orientation] = { x: 100 - distFromEdge, y: avgY };
    return true;
  }

  // Fallback horizontal limpo (ex: Select + Start ou GBA A + B)
  const avgY = clamp(visible.reduce((s, id) => s + items[id][orientation].y, 0) / visible.length, 0, 100);
  const cx = visible.reduce((s, id) => s + items[id][orientation].x, 0) / visible.length;
  const gap = orientation === 'tall' ? 22 : 12;
  const startX = clamp(cx - ((visible.length - 1) * gap) / 2, 6, 94 - (visible.length - 1) * gap);
  visible.forEach((id, i) => {
    items[id][orientation] = { x: clamp(startX + i * gap, 0, 100), y: avgY };
  });
  return true;
}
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
