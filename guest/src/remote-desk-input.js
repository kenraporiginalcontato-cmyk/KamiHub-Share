// Motor puro do Modo "Mexer no PC" (KamiHub Remote Desk — Link Web & Android).
// Zero dependências de DOM: scancodes AT Set 1 (ABNT2 BR / US), curva de aceleração
// do Trackpad, mapeamento exato de Toque Direto com zoom local e atalhos seguros.

export const CODE_TO_SCANCODE = Object.freeze({
  Escape: [0x01, false],
  Digit1: [0x02, false], Digit2: [0x03, false], Digit3: [0x04, false], Digit4: [0x05, false],
  Digit5: [0x06, false], Digit6: [0x07, false], Digit7: [0x08, false], Digit8: [0x09, false],
  Digit9: [0x0a, false], Digit0: [0x0b, false], Minus: [0x0c, false], Equal: [0x0d, false],
  Backspace: [0x0e, false], Tab: [0x0f, false],
  KeyQ: [0x10, false], KeyW: [0x11, false], KeyE: [0x12, false], KeyR: [0x13, false],
  KeyT: [0x14, false], KeyY: [0x15, false], KeyU: [0x16, false], KeyI: [0x17, false],
  KeyO: [0x18, false], KeyP: [0x19, false], BracketLeft: [0x1a, false], BracketRight: [0x1b, false],
  Enter: [0x1c, false], ControlLeft: [0x1d, false],
  KeyA: [0x1e, false], KeyS: [0x1f, false], KeyD: [0x20, false], KeyF: [0x21, false],
  KeyG: [0x22, false], KeyH: [0x23, false], KeyJ: [0x24, false], KeyK: [0x25, false],
  KeyL: [0x26, false], Semicolon: [0x27, false], Quote: [0x28, false], Backquote: [0x29, false],
  ShiftLeft: [0x2a, false], Backslash: [0x2b, false],
  KeyZ: [0x2c, false], KeyX: [0x2d, false], KeyC: [0x2e, false], KeyV: [0x2f, false],
  KeyB: [0x30, false], KeyN: [0x31, false], KeyM: [0x32, false], Comma: [0x33, false],
  Period: [0x34, false], Slash: [0x35, false], ShiftRight: [0x36, false],
  AltLeft: [0x38, false], Space: [0x39, false], CapsLock: [0x3a, false],
  F1: [0x3b, false], F2: [0x3c, false], F3: [0x3d, false], F4: [0x3e, false],
  F5: [0x3f, false], F6: [0x40, false], F7: [0x41, false], F8: [0x42, false],
  F9: [0x43, false], F10: [0x44, false], F11: [0x57, false], F12: [0x58, false],
  IntlBackslash: [0x56, false],
  IntlRo: [0x73, false], // Tecla `/ ?` dedicada do teclado brasileiro ABNT2
  ControlRight: [0x1d, true], AltRight: [0x38, true],
  Home: [0x47, true], ArrowUp: [0x48, true], PageUp: [0x49, true],
  ArrowLeft: [0x4b, true], ArrowRight: [0x4d, true],
  End: [0x4f, true], ArrowDown: [0x50, true], PageDown: [0x51, true],
  Insert: [0x52, true], Delete: [0x53, true],
  MetaLeft: [0x5b, true], MetaRight: [0x5c, true],
  PrintScreen: [0x37, true],
  NumpadEnter: [0x1c, true],
});

// Atalhos 1-toque 100% compatíveis com o OsComboFilter do Host Windows.
export const REMOTE_SHORTCUTS = Object.freeze([
  Object.freeze({ id: 'alttab', label: 'Alt+Tab', hint: 'Trocar janela', codes: ['AltLeft', 'Tab'] }),
  Object.freeze({ id: 'copy', label: 'Copiar', hint: 'Ctrl+C', codes: ['ControlLeft', 'KeyC'] }),
  Object.freeze({ id: 'paste', label: 'Colar', hint: 'Ctrl+V', codes: ['ControlLeft', 'KeyV'] }),
  Object.freeze({ id: 'cut', label: 'Recortar', hint: 'Ctrl+X', codes: ['ControlLeft', 'KeyX'] }),
  Object.freeze({ id: 'undo', label: 'Desfazer', hint: 'Ctrl+Z', codes: ['ControlLeft', 'KeyZ'] }),
  Object.freeze({ id: 'redo', label: 'Refazer', hint: 'Ctrl+Y', codes: ['ControlLeft', 'KeyY'] }),
  Object.freeze({ id: 'all', label: 'Tudo', hint: 'Ctrl+A', codes: ['ControlLeft', 'KeyA'] }),
  Object.freeze({ id: 'save', label: 'Salvar', hint: 'Ctrl+S', codes: ['ControlLeft', 'KeyS'] }),
  Object.freeze({ id: 'newtab', label: 'Nova aba', hint: 'Ctrl+T', codes: ['ControlLeft', 'KeyT'] }),
  Object.freeze({ id: 'closetab', label: 'Fechar aba', hint: 'Ctrl+W', codes: ['ControlLeft', 'KeyW'] }),
  Object.freeze({ id: 'find', label: 'Buscar', hint: 'Ctrl+F', codes: ['ControlLeft', 'KeyF'] }),
  Object.freeze({ id: 'refresh', label: 'F5', hint: 'Atualizar', codes: ['F5'] }),
  Object.freeze({ id: 'desktop', label: 'Desktop', hint: 'Win+D', codes: ['MetaLeft', 'KeyD'] }),
  Object.freeze({ id: 'start', label: 'Iniciar', hint: 'Win', codes: ['MetaLeft'] }),
  Object.freeze({ id: 'explorer', label: 'Arquivos', hint: 'Win+E', codes: ['MetaLeft', 'KeyE'] }),
  Object.freeze({ id: 'print', label: 'Print', hint: 'PrintScreen', codes: ['PrintScreen'] }),
]);

const SHIFT_SCAN = CODE_TO_SCANCODE.ShiftLeft;

// Símbolos para teclado brasileiro ABNT2 (padrão no Brasil) e US.
const SYMBOLS_ABNT2 = Object.freeze({
  ' ': ['Space', false],
  '\n': ['Enter', false],
  '\t': ['Tab', false],
  '!': ['Digit1', true],
  '@': ['Digit2', true],
  '#': ['Digit3', true],
  '$': ['Digit4', true],
  '%': ['Digit5', true],
  '&': ['Digit7', true],
  '*': ['Digit8', true],
  '(': ['Digit9', true],
  ')': ['Digit0', true],
  '-': ['Minus', false],
  '_': ['Minus', true],
  '=': ['Equal', false],
  '+': ['Equal', true],
  ',': ['Comma', false],
  '<': ['Comma', true],
  '.': ['Period', false],
  '>': ['Period', true],
  ';': ['Slash', false],
  ':': ['Slash', true],
  '/': ['IntlRo', false],
  '?': ['IntlRo', true],
  '\\': ['IntlBackslash', false],
  '|': ['IntlBackslash', true],
  "'": ['Backquote', false],
  '"': ['Backquote', true],
  '[': ['BracketRight', false],
  '{': ['BracketRight', true],
  ']': ['Backslash', false],
  '}': ['Backslash', true],
  'ç': ['Semicolon', false],
  'Ç': ['Semicolon', true],
});

const SYMBOLS_US = Object.freeze({
  ' ': ['Space', false],
  '\n': ['Enter', false],
  '\t': ['Tab', false],
  '!': ['Digit1', true],
  '@': ['Digit2', true],
  '#': ['Digit3', true],
  '$': ['Digit4', true],
  '%': ['Digit5', true],
  '^': ['Digit6', true],
  '&': ['Digit7', true],
  '*': ['Digit8', true],
  '(': ['Digit9', true],
  ')': ['Digit0', true],
  '-': ['Minus', false],
  '_': ['Minus', true],
  '=': ['Equal', false],
  '+': ['Equal', true],
  ',': ['Comma', false],
  '<': ['Comma', true],
  '.': ['Period', false],
  '>': ['Period', true],
  ';': ['Semicolon', false],
  ':': ['Semicolon', true],
  "'": ['Quote', false],
  '"': ['Quote', true],
  '/': ['Slash', false],
  '?': ['Slash', true],
  '\\': ['Backslash', false],
  '|': ['Backslash', true],
  '[': ['BracketLeft', false],
  '{': ['BracketLeft', true],
  ']': ['BracketRight', false],
  '}': ['BracketRight', true],
  '`': ['Backquote', false],
  '~': ['Backquote', true],
  'ç': ['KeyC', false],
  'Ç': ['KeyC', true],
});

// Acentos pt-BR via tecla morta do teclado ABNT2 (agudo=BracketLeft, til/circunflexo=Quote, trema/crase=Shift+BracketLeft)
const ACCENTS_ABNT2 = Object.freeze({
  'á': [['BracketLeft', false], ['KeyA', false]],
  'Á': [['BracketLeft', false], ['KeyA', true]],
  'é': [['BracketLeft', false], ['KeyE', false]],
  'É': [['BracketLeft', false], ['KeyE', true]],
  'í': [['BracketLeft', false], ['KeyI', false]],
  'Í': [['BracketLeft', false], ['KeyI', true]],
  'ó': [['BracketLeft', false], ['KeyO', false]],
  'Ó': [['BracketLeft', false], ['KeyO', true]],
  'ú': [['BracketLeft', false], ['KeyU', false]],
  'Ú': [['BracketLeft', false], ['KeyU', true]],
  'à': [['BracketLeft', true], ['KeyA', false]],
  'À': [['BracketLeft', true], ['KeyA', true]],
  'ã': [['Quote', false], ['KeyA', false]],
  'Ã': [['Quote', false], ['KeyA', true]],
  'õ': [['Quote', false], ['KeyO', false]],
  'Õ': [['Quote', false], ['KeyO', true]],
  'â': [['Quote', true], ['KeyA', false]],
  'Â': [['Quote', true], ['KeyA', true]],
  'ê': [['Quote', true], ['KeyE', false]],
  'Ê': [['Quote', true], ['KeyE', true]],
  'ô': [['Quote', true], ['KeyO', false]],
  'Ô': [['Quote', true], ['KeyO', true]],
});

function tapEventsFor(code, shift) {
  const scan = CODE_TO_SCANCODE[code];
  if (!scan) return [];
  const events = [];
  if (shift) {
    events.push({ KeyScan: { scancode: SHIFT_SCAN[0], extended: SHIFT_SCAN[1], pressed: true } });
  }
  events.push({ KeyScan: { scancode: scan[0], extended: scan[1], pressed: true } });
  events.push({ KeyScan: { scancode: scan[0], extended: scan[1], pressed: false } });
  if (shift) {
    events.push({ KeyScan: { scancode: SHIFT_SCAN[0], extended: SHIFT_SCAN[1], pressed: false } });
  }
  return events;
}

/**
 * Converte um único caractere digitado no teclado virtual do celular em uma sequência
 * de eventos `KeyScan` (press/release) compatível com `native_hid.rs` / Win32 SendInput.
 */
export function charToKeyScanEvents(ch, layout = 'abnt2') {
  if (typeof ch !== 'string' || !ch.length) return [];
  const useAbnt2 = layout !== 'us';

  if (ch >= 'a' && ch <= 'z') {
    return tapEventsFor(`Key${ch.toUpperCase()}`, false);
  }
  if (ch >= 'A' && ch <= 'Z') {
    return tapEventsFor(`Key${ch}`, true);
  }
  if (ch >= '0' && ch <= '9') {
    return tapEventsFor(`Digit${ch}`, false);
  }

  const table = useAbnt2 ? SYMBOLS_ABNT2 : SYMBOLS_US;
  if (table[ch]) {
    return tapEventsFor(table[ch][0], table[ch][1]);
  }

  if (useAbnt2 && ACCENTS_ABNT2[ch]) {
    const [dead, base] = ACCENTS_ABNT2[ch];
    return [...tapEventsFor(dead[0], dead[1]), ...tapEventsFor(base[0], base[1])];
  }

  // Fallback seguro para acentos em layout US ou caracteres combináveis: remove diacrítico
  const stripped = ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (stripped && stripped !== ch) {
    return charToKeyScanEvents(stripped[0], layout);
  }
  return [];
}

/**
 * Gera sequência de pressionamento e soltura em ordem reversa para um atalho (ex.: Ctrl+C).
 */
export function comboToKeyScanEvents(codes) {
  if (!Array.isArray(codes) || !codes.length) return [];
  const scans = codes.map((c) => CODE_TO_SCANCODE[c]).filter(Boolean);
  if (!scans.length) return [];
  const out = [];
  for (const [scancode, extended] of scans) {
    out.push({ KeyScan: { scancode, extended, pressed: true } });
  }
  for (let i = scans.length - 1; i >= 0; i--) {
    const [scancode, extended] = scans[i];
    out.push({ KeyScan: { scancode, extended, pressed: false } });
  }
  return out;
}

/**
 * Curva suave de aceleração estilo trackpad de notebook:
 * movimentos curtos e lentos dão precisão pixel a pixel; deslizes rápidos cruzam a tela toda.
 */
export function computeTrackpadDelta(dxPx, dyPx, dtMs = 16, sensitivity = 1.35) {
  if (!Number.isFinite(dxPx) || !Number.isFinite(dyPx)) return { dx: 0, dy: 0 };
  const dt = Math.max(4, Math.min(80, Number.isFinite(dtMs) ? dtMs : 16));
  const sens = Math.max(0.4, Math.min(3.0, Number.isFinite(sensitivity) ? sensitivity : 1.35));
  const dist = Math.hypot(dxPx, dyPx);
  if (dist < 0.01) return { dx: 0, dy: 0 };
  const velocity = dist / dt; // px/ms
  const accel = 1 + Math.min(2.1, Math.pow(velocity, 0.78) * 1.15);
  const gain = sens * accel;
  return {
    dx: dxPx * gain,
    dy: dyPx * gain,
  };
}

/**
 * Clampa zoom local (1.0 .. 4.0) e deslocamento (panX, panY) dentro da moldura do vídeo.
 */
export function clampViewportZoom(zoom, panX, panY, stageW, stageH) {
  const z = Math.max(1, Math.min(4.0, Number.isFinite(zoom) ? zoom : 1));
  if (z <= 1.01) return { zoom: 1, panX: 0, panY: 0 };
  const maxX = Math.max(0, ((stageW || 0) * (z - 1)) / 2);
  const maxY = Math.max(0, ((stageH || 0) * (z - 1)) / 2);
  return {
    zoom: Number(z.toFixed(3)),
    panX: Math.max(-maxX, Math.min(maxX, Number.isFinite(panX) ? panX : 0)),
    panY: Math.max(-maxY, Math.min(maxY, Number.isFinite(panY) ? panY : 0)),
  };
}

function resolveVideoBox(rect, videoWidth, videoHeight, fitMode = 'contain') {
  const vw = videoWidth || rect.width;
  const vh = videoHeight || rect.height;
  if (fitMode === 'fill') {
    return { rw: rect.width, rh: rect.height, ox: 0, oy: 0 };
  }
  if (fitMode === 'cover') {
    const scale = Math.max(rect.width / vw, rect.height / vh);
    const rw = vw * scale;
    const rh = vh * scale;
    return { rw, rh, ox: (rect.width - rw) / 2, oy: (rect.height - rh) / 2 };
  }
  const boxRatio = rect.width / rect.height;
  const vidRatio = vw / vh;
  let rw = rect.width;
  let rh = rect.height;
  let ox = 0;
  let oy = 0;
  if (vidRatio > boxRatio) {
    rh = rect.width / vidRatio;
    oy = (rect.height - rh) / 2;
  } else if (vidRatio < boxRatio) {
    rw = rect.height * vidRatio;
    ox = (rect.width - rw) / 2;
  }
  return { rw, rh, ox, oy };
}

/**
 * Mapeia um ponto `(clientX, clientY)` sobre o `<video>` (já considerando qualquer
 * `transform: translate(...) scale(...)` de zoom local, porque `getBoundingClientRect()`
 * reflete o retângulo transformado!) para coordenadas normalizadas `0..65535` do PC host.
 */
export function mapTouchToHostNorm(rect, videoWidth, videoHeight, clientX, clientY, fitMode = 'contain', cropNormRect = null) {
  if (!rect || !rect.width || !rect.height) return null;
  const { rw, rh, ox, oy } = resolveVideoBox(rect, videoWidth, videoHeight, fitMode);
  let u = null;
  let v = null;

  if (fitMode === 'fill') {
    const lx = clientX - rect.left;
    const ly = clientY - rect.top;
    if (lx < 0 || ly < 0 || lx > rect.width || ly > rect.height) return null;
    u = lx / rect.width;
    v = ly / rect.height;
  } else if (fitMode === 'cover') {
    if (clientX < rect.left || clientY < rect.top || clientX > rect.left + rect.width || clientY > rect.top + rect.height) {
      return null;
    }
    u = (clientX - rect.left - ox) / rw;
    v = (clientY - rect.top - oy) / rh;
  } else {
    const lx = clientX - rect.left - ox;
    const ly = clientY - rect.top - oy;
    if (lx < -4 || ly < -4 || lx > rw + 4 || ly > rh + 4) return null;
    u = Math.max(0, Math.min(1, lx / rw));
    v = Math.max(0, Math.min(1, ly / rh));
  }

  if (!Number.isFinite(u) || !Number.isFinite(v)) return null;
  if (cropNormRect && Number.isFinite(cropNormRect.w) && Number.isFinite(cropNormRect.h) &&
      cropNormRect.w > 0 && cropNormRect.h > 0) {
    u = cropNormRect.x + u * cropNormRect.w;
    v = cropNormRect.y + v * cropNormRect.h;
  }

  return {
    norm_x: Math.round(Math.max(0, Math.min(1, u)) * 65535),
    norm_y: Math.round(Math.max(0, Math.min(1, v)) * 65535),
  };
}

/**
 * Inversa matemática exata de `mapTouchToHostNorm`: projeta a coordenada normalizada
 * `[0..1, 0..1]` do desktop remoto para o pixel exato `(x, y)` na tela do celular
 * (para desenhar o cursor local 16-bit em 0 ms sincronizado com o Windows!).
 */
export function hostNormToClientPoint(rect, videoWidth, videoHeight, u, v, fitMode = 'contain', cropNormRect = null) {
  if (!rect || !rect.width || !rect.height) return null;
  let lu = Number.isFinite(u) ? Math.max(0, Math.min(1, u)) : 0.5;
  let lv = Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0.5;
  if (cropNormRect && Number.isFinite(cropNormRect.w) && Number.isFinite(cropNormRect.h) &&
      cropNormRect.w > 0 && cropNormRect.h > 0) {
    lu = Math.max(0, Math.min(1, (lu - cropNormRect.x) / cropNormRect.w));
    lv = Math.max(0, Math.min(1, (lv - cropNormRect.y) / cropNormRect.h));
  }
  const { rw, rh, ox, oy } = resolveVideoBox(rect, videoWidth, videoHeight, fitMode);
  return {
    x: rect.left + ox + lu * rw,
    y: rect.top + oy + lv * rh,
  };
}

/**
 * Move o cursor virtual normalizado `(u, v)` em `[0..1, 0..1]` no modo Trackpad Absoluto
 * usando a curva de aceleração estilo notebook escalada à largura/altura do vídeo exibido.
 */
export function advanceTrackpadCursor(u, v, dxPx, dyPx, renderW, renderH, dtMs = 16, sensitivity = 1.35) {
  const curU = Number.isFinite(u) ? u : 0.5;
  const curV = Number.isFinite(v) ? v : 0.5;
  const w = Math.max(120, Number.isFinite(renderW) ? renderW : 800);
  const h = Math.max(120, Number.isFinite(renderH) ? renderH : 450);
  const delta = computeTrackpadDelta(dxPx, dyPx, dtMs, sensitivity);
  const nextU = Math.max(0, Math.min(1, curU + delta.dx / w));
  const nextV = Math.max(0, Math.min(1, curV + delta.dy / h));
  return {
    u: nextU,
    v: nextV,
    norm_x: Math.round(nextU * 65535),
    norm_y: Math.round(nextV * 65535),
  };
}

/**
 * Quando o vídeo está ampliado (`zoom > 1.05`), acompanha suavemente o cursor local
 * sempre que ele se aproxima das bordas da tela do celular (auto-pan estilo TeamViewer Pro).
 */
export function computeZoomAutoPan(cursorX, cursorY, stageRect, zoom, panX, panY) {
  if (!stageRect || !stageRect.width || !stageRect.height || zoom <= 1.05) {
    return { panX, panY, changed: false };
  }
  const marginX = Math.max(28, stageRect.width * 0.13);
  const marginY = Math.max(24, stageRect.height * 0.15);
  let shiftX = 0;
  let shiftY = 0;
  const lx = cursorX - stageRect.left;
  const ly = cursorY - stageRect.top;
  if (lx < marginX) shiftX = (marginX - lx) * 0.65;
  else if (lx > stageRect.width - marginX) shiftX = -(lx - (stageRect.width - marginX)) * 0.65;
  if (ly < marginY) shiftY = (marginY - ly) * 0.65;
  else if (ly > stageRect.height - marginY) shiftY = -(ly - (stageRect.height - marginY)) * 0.65;
  if (Math.abs(shiftX) < 0.5 && Math.abs(shiftY) < 0.5) {
    return { panX, panY, changed: false };
  }
  const clamped = clampViewportZoom(zoom, panX + shiftX, panY + shiftY, stageRect.width, stageRect.height);
  return {
    panX: clamped.panX,
    panY: clamped.panY,
    changed: Math.abs(clamped.panX - panX) > 0.4 || Math.abs(clamped.panY - panY) > 0.4,
  };
}

/**
 * Calcula a diferença limpa `{ backspaces, insert }` entre dois valores do campo de texto
 * no IME do Android (Gboard/SwiftKey), evitando duplicação de letras e perda de Backspace.
 */
export function computeTextDiffForIme(prevVal, nextVal) {
  const a = Array.from(String(prevVal ?? ''));
  const b = Array.from(String(nextVal ?? ''));
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i += 1;
  return {
    backspaces: a.length - i,
    insert: b.slice(i).join(''),
  };
}
