// Bounding boxes of the original 128×96 transparent KamiHub controller layers.
// Keep both states in the same frame so a press never moves the touch target.
const xbox = {
  a: ['botao_A', 88, 41, 13, 13], b: ['botao_B', 96, 33, 13, 13],
  x: ['botao_X', 80, 33, 13, 13], y: ['botao_Y', 88, 25, 13, 13],
  lb: ['LB', 18, 14, 30, 11], rb: ['RB', 80, 14, 30, 11],
  lt: ['LT', 23, 2, 18, 13], rt: ['RT', 87, 2, 18, 13],
  back: ['back', 49, 37, 11, 9], start: ['start', 69, 37, 11, 9],
  ls: ['analog_esq', 26, 30, 17, 17], rs: ['analog_dir', 72, 52, 17, 17],
  ls_base: ['base_analog_esq', 24, 28, 21, 21], rs_base: ['base_analog_dir', 71, 51, 19, 19],
  dpad: ['dpad_base', 40, 52, 17, 17],
};
const ds4 = {
  a: ['botao_xis', 94, 41, 13, 13], b: ['botao_circulo', 102, 33, 13, 13],
  x: ['botao_quadrado', 86, 33, 13, 13], y: ['botao_triangulo', 94, 25, 13, 13],
  lb: ['L1', 16, 14, 30, 11], rb: ['R1', 82, 14, 30, 11],
  lt: ['L2', 21, 2, 18, 13], rt: ['R2', 89, 2, 18, 13],
  back: ['share', 36, 24, 8, 11], start: ['options', 84, 24, 8, 11],
  ls: ['analog_esq', 38, 50, 17, 17], rs: ['analog_dir', 74, 50, 17, 17],
  ls_base: ['base_analog_esq', 36, 48, 21, 21], rs_base: ['base_analog_dir', 72, 48, 21, 21],
  dpad: [null, 18, 29, 21, 21],
};
const directions = { up: 'cima', down: 'baixo', left: 'esquerda', right: 'direita' };
const layers = new Map();

function getLayer(kind, name) {
  const path = kind + '/' + name;
  if (!layers.has(path)) {
    const img = new Image();
    layers.set(path, new Promise(resolve => {
      img.onload = () => resolve(img);
      img.onerror = () => {
        layers.delete(path);
        resolve(null);
      };
    }));
    img.src = new URL('../assets/controles/camadas/' + path + '.png', import.meta.url).href;
  }
  return layers.get(path);
}

function frame(kind, shape, name, alternate) {
  const [, x, y, width, height] = shape;
  const node = document.createElement('canvas');
  node.width = width;
  node.height = height;
  if (alternate) node.className = 'kh-art-down';
  getLayer(kind, name).then(img => {
    if (img) node.getContext('2d')?.drawImage(img, -x, -y);
  });
  return node;
}

export function padArt(action, kind = 'xbox360') {
  if (!document.getElementById('kh-art-style')) {
    const style = document.createElement('style');
    style.id = 'kh-art-style';
    style.textContent = [
      '.kh-pad-art { display:block; width:100%; height:100%; position:relative; pointer-events:none; user-select:none; }',
      '.kh-pad-art > canvas { position:absolute; inset:0; width:100%; height:100%; object-fit:contain; image-rendering:pixelated; }',
      '.kh-pad-art > .kh-art-down, :is(.is-pressed > .kh-pad-art,.kh-pad-art.is-pressed) > .kh-art-up { visibility:hidden; }',
      ':is(.is-pressed > .kh-pad-art,.kh-pad-art.is-pressed) > .kh-art-down { visibility:visible; }',
      '.kh-pad-art > canvas[hidden] { display:none; }',
    ].join('\n');
    document.head.append(style);
  }
  const root = document.createElement('span');
  root.className = 'kh-pad-art';
  root.setAttribute('aria-hidden', 'true');
  const isSony = kind === 'ds4';
  kind = isSony ? 'ds4' : 'xbox360';
  const model = isSony ? ds4 : xbox;
  const id = { l3: 'ls', r3: 'rs' }[action] || action;
  const directional = id.startsWith('dpad_');
  const shape = model[directional ? 'dpad' : id];
  root.setPressed = value => root.classList.toggle('is-pressed', Boolean(value));
  if (!shape) return root;
  const [name] = shape;
  if (id === 'dpad' || directional) {
    const pieces = [];
    if (!isSony) root.append(frame(kind, shape, name));
    for (const [key, label] of Object.entries(directions)) {
      const base = 'dpad_' + label;
      const idle = isSony ? frame(kind, shape, base + '_solto') : null;
      const pressed = frame(kind, shape, base + (isSony ? '_apertado' : ''));
      if (idle) root.append(idle);
      root.append(pressed);
      pieces.push({ key, idle, pressed });
    }
    root.setDpad = (values = {}) => {
      for (const { key, idle, pressed } of pieces) {
        const active = Boolean(values[key]) || id === 'dpad_' + key;
        if (idle) idle.hidden = active;
        pressed.hidden = !active;
      }
    };
    root.setDpad();
  } else if (id.endsWith('_base')) {
    root.append(frame(kind, shape, name));
  } else {
    const trigger = id === 'lt' || id === 'rt';
    const idle = frame(kind, shape, name + (trigger ? '_fundo' : '_solto'));
    if (!trigger) idle.className = 'kh-art-up';
    root.append(idle, frame(kind, shape, name + (trigger ? '_cheio' : '_apertado'), true));
  }
  return root;
}
