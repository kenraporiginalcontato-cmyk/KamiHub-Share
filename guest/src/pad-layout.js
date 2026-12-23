// Posições relativas ao campo de jogo. Retrato e paisagem têm composições
// próprias. Atribuição, tamanho e resposta do controle acompanham o perfil.
import { computeGamepadStateFromActions } from './pad-mapping.js?v=195';
import {
  PAD_LABEL_THEMES,
  PAD_LABEL_THEME_META,
  normalizeLabelTheme,
  resolveLabelTheme,
  themeButtonLabel,
} from './pad-art.js?v=195';

export {
  PAD_LABEL_THEMES,
  PAD_LABEL_THEME_META,
  normalizeLabelTheme,
  resolveLabelTheme,
  themeButtonLabel,
};

export const PRESETS = {
  full: 'Completo',
  gba: 'GBA',
  ps2: 'PS2',
  gc: 'GameCube',
  wii: 'Wii Clássico',
  wiimote: 'Wii Horizontal',
  nunchuk: 'Wii Nunchuk',
  nds: 'Nintendo DS',
  fight: 'Luta',
  'tps-re5': 'TPS / RE5',
  fight6: 'Luta 6 Botões',
  racing: 'Corrida',
  platform: 'Plataforma',
  rpg: 'RPG / Turnos',
};

export const PRESET_GALLERY = Object.freeze([
  Object.freeze({ id: 'full', label: 'Completo', icon: '🎮', hint: 'Todos os botões Xbox' }),
  Object.freeze({ id: 'ps2', label: 'PS2', icon: '△', hint: 'Estilo DualShock' }),
  Object.freeze({ id: 'gba', label: 'GBA', icon: '👾', hint: 'D-Pad + A/B + L/R' }),
  Object.freeze({ id: 'gc', label: 'GameCube', icon: '🟣', hint: 'A, B, X, Y, Z e analógico C' }),
  Object.freeze({ id: 'wii', label: 'Wii Clássico', icon: '🎮', hint: 'Dois analógicos e ZL/ZR' }),
  Object.freeze({ id: 'wiimote', label: 'Wii Horizontal', icon: '↔', hint: 'Direcional, 1, 2 e agitar' }),
  Object.freeze({ id: 'nunchuk', label: 'Wii Nunchuk', icon: '🕹', hint: 'Analógico, C, Z e Wii Remote' }),
  Object.freeze({ id: 'nds', label: 'Nintendo DS', icon: '▣', hint: 'Direcional, A, B, X, Y e L/R' }),
  Object.freeze({ id: 'fight', label: 'Luta', icon: '🥊', hint: 'Clássico 4+2 botões' }),
  Object.freeze({ id: 'tps-re5', label: 'TPS / RE5', icon: '🧟', hint: '2 sticks + L2/R2 grandes' }),
  Object.freeze({ id: 'fight6', label: 'Luta 6 Botões', icon: '🥋', hint: 'Arcade 2×3 + D-Pad amplo' }),
  Object.freeze({ id: 'racing', label: 'Corrida', icon: '🏎', hint: 'Stick amplo + pedais L2/R2' }),
  Object.freeze({ id: 'platform', label: 'Plataforma', icon: '🍄', hint: 'D-Pad + A/X destacados' }),
  Object.freeze({ id: 'rpg', label: 'RPG / Turnos', icon: '⚔', hint: 'D-Pad + A/B/X/Y limpo' }),
]);

export const PROFILE_STORE = 'kamihub.guest.touch.v1';

// Mapeamento padrão da Camada Extra (FN). Chaves e valores usam os IDs canônicos do pad.
export const DEFAULT_FN_MAP = Object.freeze({
  a: 'r3',
  b: 'l3',
  x: 'back',
  y: 'start',
  lb: 'lt',
  rb: 'rt',
});

const FN_ALIASES = Object.freeze({
  select: 'back',
  l1: 'lb',
  r1: 'rb',
  l2: 'lt',
  r2: 'rt',
});

export const GHOST_SECONDARY_IDS = Object.freeze(['back', 'start', 'l3', 'r3', 'fn']);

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

export function padGroupLabel(group, kind = 'xbox360', labelTheme = 'auto') {
  if (!group) return '';
  const resolved = resolveLabelTheme(labelTheme, kind);
  if (resolved === 'nintendo') {
    if (group.id === 'face') return 'B / A / Y / X';
    if (group.id === 'triggers') return 'ZL + ZR';
    if (group.id === 'bumpers') return 'L + R';
    if (group.id === 'menu') return '- + +';
  } else if (resolved === 'pixel16') {
    if (group.id === 'face') return '★ / ◆ / ● / ▲';
    if (group.id === 'triggers') return 'L2 + R2';
    if (group.id === 'bumpers') return 'L1 + R1';
    if (group.id === 'menu') return 'SEL + RUN';
  }
  return resolved === 'ps' ? group.ps2Label : group.label;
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
// Labels describe the host's libretro destinations. The on-wire XInput bits
// never change when the player selects a different drawing.
const nintendo = { a:'B', b:'A', x:'Y', y:'X', lb:'L', rb:'R' };
export const CONSOLE_LABELS = Object.freeze({
  gc: { ...nintendo, lt:'L',rt:'R',rb:'Z',rs:'C' },
  wii: { ...nintendo, lt:'L',rt:'R',lb:'ZL',rb:'ZR',back:'-',start:'+',r3:'Home' },
  wiimote: { a:'1',b:'2',x:'B',y:'A',rt:'Agitar',back:'-',start:'+',r3:'Home' },
  nunchuk: { a:'B',b:'A',x:'Z',y:'C',lb:'-',rb:'+',back:'2',start:'1',lt:'Agitar N',rt:'Agitar Wii',r3:'Home' },
  nds: nintendo,
});
const controlLabels = { ls: 'E', rs: 'D', dpad: 'D-pad', fn: 'FN' };

export function faceLabel(preset, action, labelTheme = 'auto', grantKind = 'xbox360') {
  if (action === 'fn') return 'FN';
  if (action.startsWith('ls_') || action.startsWith('rs_')) return ACTIONS[action];
  const normTheme = normalizeLabelTheme(labelTheme);
  if (normTheme !== 'auto') {
    const themed = themeButtonLabel(normTheme, action, grantKind);
    if (themed) return themed;
  }
  const custom = preset === 'ps2' ? ps2 : preset === 'gba' ? gba : CONSOLE_LABELS[preset] || {};
  return custom[action] || BUTTONS[action] || controlLabels[action];
}

export function controlName(preset, action, labelTheme = 'auto', grantKind = 'xbox360') {
  if (action === 'fn') return 'Camada FN';
  if (STICKS[action]) return STICKS[action];
  for (const [id, name] of Object.entries({ ls: 'Analógico E', rs: 'Analógico D', dpad: 'Direcional' })) {
    if (action.startsWith(id + '_')) return name + ' ' + BUTTONS[action.replace(id, 'dpad')];
  }
  const label = faceLabel(preset, action, labelTheme, grantKind);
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
  fn: [50, 12, 50, 9],
};

export const CONTROLS = Object.freeze(Object.keys(defaults));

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
const tpsRe5Layout = {
  ls: [10, 49, 20, 36], rs: [71, 75, 79, 71], dpad: [28, 76, 20, 71],
  a: [89, 64, 79, 50], b: [96, 48, 93, 37],
  x: [82, 48, 65, 37], y: [89, 32, 79, 24],
  lt: [7, 11, 13, 9], lb: [21, 11, 36, 9],
  rt: [93, 11, 87, 9], rb: [79, 11, 64, 9],
  l3: [10, 88, 14, 92], r3: [90, 88, 86, 92],
  back: [44, 86, 38, 92], start: [56, 86, 62, 92],
};
const fight6Layout = {
  dpad: [14, 58, 22, 54],
  x: [71, 45, 56, 40], y: [81, 41, 72, 36], rb: [93, 37, 90, 32],
  a: [71, 69, 56, 60], b: [81, 65, 72, 56], rt: [93, 61, 90, 52],
  lt: [7, 12, 13, 10], lb: [20, 12, 34, 10],
  back: [42, 86, 37, 90], start: [55, 86, 63, 90],
};
const racingLayout = {
  ls: [15, 58, 24, 56],
  rt: [90, 66, 84, 64], lt: [73, 68, 59, 66],
  a: [89, 36, 86, 34], b: [76, 39, 68, 37],
  lb: [10, 14, 16, 12], rb: [90, 14, 84, 12],
  back: [42, 87, 37, 90], start: [56, 87, 63, 90],
};
const platformLayout = {
  dpad: [15, 58, 22, 54],
  a: [88, 66, 80, 58], x: [76, 50, 62, 44],
  b: [95, 48, 93, 42], y: [86, 32, 78, 28],
  lt: [7, 12, 13, 10], lb: [20, 12, 34, 10],
  rb: [80, 12, 66, 10], rt: [93, 12, 87, 10],
  back: [43, 86, 37, 90], start: [56, 86, 63, 90],
};
const rpgLayout = {
  dpad: [16, 58, 22, 52],
  a: [88, 66, 80, 56], b: [95, 49, 93, 41],
  x: [80, 49, 66, 41], y: [88, 32, 80, 26],
  lb: [11, 15, 16, 12], rb: [89, 15, 84, 12],
  back: [42, 85, 37, 90], start: [58, 85, 63, 90],
};

const PRESET_SPECS = {
  gc: {
    extra: { b:[87,51,79,38], a:[79,62,63,49], x:[82,33,66,23], y:[95,38,93,27], rs:[66,71,79,72], start:[49,85,62,91] },
    hidden: id => ['lb','back','l3','r3','fn'].includes(id),
    scale: id => id==='b'?117:100,
  },
  wii: { extra:{}, hidden:id=>['l3','fn'].includes(id), scale:()=>100 },
  wiimote: {
    extra:{ dpad:[12,55,20,36], ls:[29,63,20,70], a:[76,58,65,51], b:[90,58,88,51],
      x:[75,31,65,29], y:[89,31,88,29], r3:[50,52,50,72] },
    hidden:id=>['lt','lb','rb','l3','fn','rs'].includes(id),
    scale:()=>100,
  },
  nunchuk: { extra:{}, hidden:id=>['l3','fn'].includes(id), scale:()=>100 },
  nds: { extra:rpgLayout, hidden:id=>['ls','rs','lt','rt','l3','r3','fn'].includes(id), scale:()=>100 },
  gba: {
    extra: gbaLayout,
    hidden: id => !(id in gbaLayout) && !['start', 'back'].includes(id),
    scale: id => (['a', 'b', 'dpad'].includes(id) ? 125 : 100),
  },
  fight: {
    extra: fightLayout,
    hidden: id => ['rs', 'l3', 'r3', 'fn'].includes(id),
    scale: () => 100,
  },
  'tps-re5': {
    extra: tpsRe5Layout,
    hidden: id => id === 'fn',
    scale: id => (['lt', 'rt'].includes(id) ? 115 : ['ls', 'rs'].includes(id) ? 105 : 100),
  },
  fight6: {
    extra: fight6Layout,
    hidden: id => ['ls', 'rs', 'l3', 'r3', 'fn'].includes(id),
    scale: id => (id === 'dpad' ? 120 : ['a', 'b', 'x', 'y'].includes(id) ? 105 : 100),
  },
  racing: {
    extra: racingLayout,
    hidden: id => ['rs', 'dpad', 'x', 'y', 'l3', 'r3', 'fn'].includes(id),
    scale: id => (id === 'rt' ? 130 : id === 'lt' ? 125 : id === 'ls' ? 120 : 100),
  },
  platform: {
    extra: platformLayout,
    hidden: id => ['ls', 'rs', 'l3', 'r3', 'fn'].includes(id),
    scale: id => (['dpad', 'a', 'x'].includes(id) ? 118 : 100),
  },
  rpg: {
    extra: rpgLayout,
    hidden: id => ['ls', 'rs', 'lt', 'rt', 'l3', 'r3', 'fn'].includes(id),
    scale: id => (id === 'dpad' ? 120 : id === 'a' ? 110 : 100),
  },
};

export function normalizeFnMap(raw) {
  const out = { ...DEFAULT_FN_MAP };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [rawKey, rawTarget] of Object.entries(raw)) {
    const key = FN_ALIASES[rawKey] || rawKey;
    const target = FN_ALIASES[rawTarget] || rawTarget;
    if (Object.hasOwn(ACTIONS, key) && Object.hasOwn(ACTIONS, target)) {
      out[key] = target;
    }
  }
  return out;
}

export function resolveFnAction(baseAction, fnMap = DEFAULT_FN_MAP) {
  if (typeof baseAction !== 'string') return baseAction;
  const key = FN_ALIASES[baseAction] || baseAction;
  const mapped = fnMap && typeof fnMap === 'object' ? (fnMap[key] || fnMap[baseAction]) : null;
  const target = mapped ? (FN_ALIASES[mapped] || mapped) : null;
  return target && Object.hasOwn(ACTIONS, target) ? target : baseAction;
}

export function createProfile(preset) {
  const spec = PRESET_SPECS[preset];
  const extra = spec ? spec.extra : {};
  const items = {};
  for (const [id, fallback] of Object.entries(defaults)) {
    const [x, y, px, py] = extra[id] || fallback;
    const hidden = spec ? spec.hidden(id) : id === 'fn';
    items[id] = {
      action: id,
      shown: !hidden,
      wide: { x, y },
      tall: { x: px, y: py },
      scale: spec ? spec.scale(id) : 100,
      opacity: 76,
    };
    if (STICKS[id]) Object.assign(items[id], { deadzone: 12, gain: 100, flipX: false, flipY: false });
  }
  return {
    preset,
    name: PRESETS[preset],
    touch: true,
    kind: preset === 'ps2' ? 'ds4' : 'xbox360',
    labelTheme: 'auto',
    floatingLeftStick: false,
    autoWalkEnabled: true,
    ghostFade: false,
    fnMap: { ...DEFAULT_FN_MAP },
    items,
  };
}

export const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const number = (value, fallback, min, max) => Number.isFinite(value) ? clamp(value, min, max) : fallback;
export const profileName = value => typeof value === 'string'
  ? value.trim().replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 26) : '';

const roundCoord = value => Math.round(value * 10000) / 10000;

/**
 * Espelha horizontalmente um layout de controle touch para canhotos (ou reverte para destros),
 * preservando a orientação natural do diamante A/B/X/Y (X à esquerda, B à direita, Y em cima, A embaixo)
 * em torno do novo centro espelhado do grupo `face`.
 * Função pura: não altera o objeto original e suporta coordenadas `0..1` ou `0..100` (`wide`/`tall` ou plano).
 */
export function mirrorTouchLayout(layout) {
  if (!layout || typeof layout !== 'object') return layout;
  const clone = JSON.parse(JSON.stringify(layout));
  const map = clone.items && typeof clone.items === 'object' ? clone.items : clone;
  const entries = Object.entries(map).filter(([, v]) => v && typeof v === 'object');
  if (!entries.length) return clone;

  const hasOrientations = entries.some(([, v]) =>
    (v.wide && Number.isFinite(v.wide.x)) || (v.tall && Number.isFinite(v.tall.x)));

  const planes = hasOrientations ? ['wide', 'tall'] : [null];
  for (const plane of planes) {
    const getPos = entry => (plane ? entry?.[plane] : entry);
    const coords = entries
      .map(([id, item]) => ({ id, item, pos: getPos(item) }))
      .filter(({ pos }) => pos && Number.isFinite(pos.x));
    if (!coords.length) continue;

    // Detecta automaticamente se as coordenadas estão em 0..1 ou em 0..100.
    const maxVal = Math.max(...coords.map(({ pos }) => Math.abs(pos.x)));
    const scale = maxVal <= 1 ? 1 : 100;

    // Guarda posições originais antes de espelhar.
    const origX = new Map(coords.map(({ id, pos }) => [id, pos.x]));

    for (const { pos } of coords) {
      pos.x = roundCoord(clamp(scale - pos.x, 0, scale));
    }

    // Preserva a geometria relativa do diamante A/B/X/Y em torno do novo centro espelhado.
    const faceAll = ['a', 'b', 'x', 'y']
      .map(id => coords.find(c => c.id === id))
      .filter(Boolean);
    const faceRef = faceAll.some(c => typeof c.item.shown === 'boolean')
      ? faceAll.filter(c => c.item.shown)
      : faceAll;
    const faceTargets = faceAll.length >= 2 ? faceAll : faceRef;

    if (faceRef.length >= 2) {
      const origCx = faceRef.reduce((sum, c) => sum + origX.get(c.id), 0) / faceRef.length;
      const newCx = scale - origCx;
      let shift = 0;
      const desired = faceTargets.map(c => ({ c, x: newCx + (origX.get(c.id) - origCx) }));
      const minX = Math.min(...desired.map(d => d.x));
      const maxX = Math.max(...desired.map(d => d.x));
      if (minX < 0) shift = -minX;
      else if (maxX > scale) shift = scale - maxX;
      for (const { c, x } of desired) {
        c.pos.x = roundCoord(clamp(x + shift, 0, scale));
      }
    }
  }

  return clone;
}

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
    profile.labelTheme = normalizeLabelTheme(input?.labelTheme);
    profile.floatingLeftStick = input?.floatingLeftStick === true;
    profile.autoWalkEnabled = input?.autoWalkEnabled !== false;
    profile.ghostFade = input?.ghostFade === true;
    profile.fnMap = normalizeFnMap(input?.fnMap);
    for (const [key, item] of Object.entries(profile.items)) {
      const source = input?.items?.[key];
      if (!source) continue;
      if (key === 'fn') {
        item.action = 'fn';
      } else {
        const targets = STICKS[key] ? STICKS : ACTIONS;
        if (typeof source.action === 'string' && Object.hasOwn(targets, source.action)) item.action = source.action;
      }
      if (typeof source.shown === 'boolean') item.shown = source.shown;
      item.scale = number(source.scale, item.scale, 60, 180);
      item.opacity = number(source.opacity, item.opacity, 15, 100);
      for (const mode of ['tall', 'wide']) {
        for (const axis of ['x', 'y']) item[mode][axis] = number(source[mode]?.[axis], item[mode][axis], 0, 100);
      }
      if (STICKS[key]) {
        item.deadzone = number(source.deadzone, item.deadzone, 0, 45);
        item.gain = number(source.gain, item.gain, 50, 175);
        item.flipX = source.flipX === true;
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
  const horizontal = ['lt', 'rt', 'lb', 'rb', 'back', 'start', 'fn'].includes(id);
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
  return {
    x: (item.flipX ? -dx : dx) * factor,
    y: (item.flipY ? dy : -dy) * factor,
  };
}

export function touchesToState(touches) {
  const pressed = new Set();
  const axes = [];
  for (const { action, x, y } of touches) {
    if (action === 'fn') continue;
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
