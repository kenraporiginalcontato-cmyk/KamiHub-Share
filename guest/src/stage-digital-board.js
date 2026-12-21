// Painel Digital Flutuante Rotacionável 16-bit (KamiHub v1.7.0)
// Renderiza placas, post-its, avisos e letreiros LED multi-linha em PNG nítido
// compatível com StageMediaControl (rotação 360°, espelho, fixação e edição in-place).

export const MAX_BOARD_TEXT_LEN = 200;
export const MAX_BOARD_TITLE_LEN = 36;
const MAX_BOARD_REGISTRY = 128;

export const BOARD_THEMES = Object.freeze({
  neon: Object.freeze({
    id: 'neon',
    label: 'LED Neon',
    bg: '#090e22',
    inner: '#0f1734',
    headerBg: '#15224a',
    text: '#f5fbff',
    shadow: '#040610',
    scanline: true,
  }),
  note: Object.freeze({
    id: 'note',
    label: 'Post-it Pixel',
    bg: '#fff08a',
    inner: '#ffe868',
    headerBg: '#f0ca32',
    text: '#1a1020',
    shadow: '#140c1a',
    scanline: false,
  }),
  arcade: Object.freeze({
    id: 'arcade',
    label: 'Placa Arcade',
    bg: '#161030',
    inner: '#23184a',
    headerBg: '#32206a',
    text: '#fff6d8',
    shadow: '#090514',
    scanline: true,
  }),
  alert: Object.freeze({
    id: 'alert',
    label: 'Aviso Urgente',
    bg: '#2b0811',
    inner: '#450d1a',
    headerBg: '#7a1123',
    text: '#fff4dc',
    shadow: '#0c0205',
    scanline: false,
  }),
});

export const BOARD_COLORS = Object.freeze([
  Object.freeze({ id: 'amarelo', label: 'Ouro', hex: '#FFD23C', paper: '#FFF08A', paperShade: '#E9CA38', ink: '#1A1020' }),
  Object.freeze({ id: 'ciano', label: 'Ciano', hex: '#5CE1E6', paper: '#C7FAFF', paperShade: '#88DBE6', ink: '#10202A' }),
  Object.freeze({ id: 'rosa', label: 'Rosa', hex: '#FF70B8', paper: '#FFD3EA', paperShade: '#F09BC6', ink: '#260C1A' }),
  Object.freeze({ id: 'verde', label: 'Verde', hex: '#48D964', paper: '#C9FFD2', paperShade: '#8BE39A', ink: '#0E2414' }),
  Object.freeze({ id: 'vermelho', label: 'Coral', hex: '#FF4F64', paper: '#FFD0D6', paperShade: '#F094A0', ink: '#290A10' }),
  Object.freeze({ id: 'violeta', label: 'Violeta', hex: '#9955FF', paper: '#E2D0FF', paperShade: '#B998F2', ink: '#1A0E2E' }),
]);

const VALID_ALIGNS = new Set(['center', 'left']);
const VALID_SIZES = new Set(['sm', 'md', 'lg']);
const BOARD_ID_RE = /^[A-Za-z0-9_.:-]{1,64}$/;

export const MARQUEE_THEMES = Object.freeze({
  neon: Object.freeze({
    id: 'neon',
    bg: '#070b1a',
    dotOff: '#131d3d',
    border: '#00f0ff',
    secondary: '#ff3dc8',
    text: '#6af7ff',
    glow: '#00f0ff',
    ledA: '#00f0ff',
    ledB: '#ff3dc8',
  }),
  retro: Object.freeze({
    id: 'retro',
    bg: '#130c26',
    dotOff: '#25184a',
    border: '#ffd23c',
    secondary: '#9955ff',
    text: '#ffd23c',
    glow: '#ff9a2e',
    ledA: '#ffd23c',
    ledB: '#ff9a2e',
  }),
  alert: Object.freeze({
    id: 'alert',
    bg: '#1e050b',
    dotOff: '#3b0b16',
    border: '#ff4f64',
    secondary: '#ffd23c',
    text: '#fff08a',
    glow: '#ff4f64',
    ledA: '#ff4f64',
    ledB: '#ffd23c',
  }),
  cozy: Object.freeze({
    id: 'cozy',
    bg: '#1c120d',
    dotOff: '#332218',
    border: '#f5b85c',
    secondary: '#6de3a0',
    text: '#fff4dc',
    glow: '#f5b85c',
    ledA: '#ffd23c',
    ledB: '#6de3a0',
  }),
});

export const MARQUEE_SPEEDS = Object.freeze({
  slow: Object.freeze({ id: 'slow', label: 'Lento', wPerSec: 0.2 }),
  normal: Object.freeze({ id: 'normal', label: 'Normal', wPerSec: 0.36 }),
  fast: Object.freeze({ id: 'fast', label: 'Rápido', wPerSec: 0.6 }),
});

function boardThemeToMarqueeTheme(boardTheme) {
  if (boardTheme === 'arcade') return 'retro';
  if (boardTheme === 'alert') return 'alert';
  if (boardTheme === 'note') return 'cozy';
  return 'neon';
}

function sanitizeMarqueeText(raw) {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/\r?\n+/g, ' · ')
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .slice(0, 180);
}

export function buildMarqueeWidget(rawSpec, nowMs = Date.now()) {
  const spec = sanitizeBoardSpec(rawSpec);
  const combined = spec.title && spec.text
    ? `${spec.title}: ${spec.text}`
    : (spec.text || spec.title || 'KAMIHUB AO VIVO');
  const text = sanitizeMarqueeText(combined) || 'KAMIHUB AO VIVO';
  const theme = Object.hasOwn(MARQUEE_THEMES, rawSpec?.marqueeTheme)
    ? rawSpec.marqueeTheme
    : boardThemeToMarqueeTheme(spec.theme);
  const speed = Object.hasOwn(MARQUEE_SPEEDS, spec.marqueeSpeed) ? spec.marqueeSpeed : 'normal';
  const t0 = Number.isFinite(nowMs) && nowMs >= 0 ? Math.round(nowMs) : Date.now();
  return Object.freeze({ kind: 'marquee', text, theme, speed, t0 });
}

/**
 * Desenha um quadro determinístico do Letreiro LED Rolante 16-bit (Marquee).
 * Rola em loop contínuo baseado em `(nowMs - widget.t0)` para sincronia entre peers e "Ver no jogo".
 */
export function drawDigitalBoardMarqueeFrame(ctx, w, h, rawWidget, nowMs = Date.now()) {
  if (!ctx || !(w > 0 && h > 0)) return;
  const widget = rawWidget && typeof rawWidget === 'object' ? rawWidget : {};
  const themeKey = typeof widget.theme === 'string' && Object.hasOwn(MARQUEE_THEMES, widget.theme)
    ? widget.theme
    : 'neon';
  const speedKey = typeof widget.speed === 'string' && Object.hasOwn(MARQUEE_SPEEDS, widget.speed)
    ? widget.speed
    : 'normal';
  const palette = MARQUEE_THEMES[themeKey];
  const speedCfg = MARQUEE_SPEEDS[speedKey];
  const text = sanitizeMarqueeText(widget.text) || 'KAMIHUB AO VIVO';
  const t0 = Number.isFinite(widget.t0) && widget.t0 >= 0 ? widget.t0 : 0;

  const shadow = Math.max(4, Math.round(Math.min(w, h) * 0.04));
  const border = Math.max(3, Math.round(Math.min(w, h) * 0.032));
  const bw = w - shadow;
  const bh = h - shadow;

  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, w, h);

  // Sombra sólida 16-bit + contorno externo preto
  ctx.fillStyle = '#05030d';
  ctx.fillRect(shadow, shadow, bw, bh);
  ctx.fillStyle = '#1a1020';
  ctx.fillRect(0, 0, bw, bh);

  // Borda LED dupla do tema
  const ix = border;
  const iy = border;
  const iw = bw - border * 2;
  const ih = bh - border * 2;
  ctx.fillStyle = palette.border;
  ctx.fillRect(ix, iy, iw, ih);

  const rim = Math.max(2, Math.round(border * 0.85));
  const sx = ix + rim;
  const sy = iy + rim;
  const sw = Math.max(8, iw - rim * 2);
  const sh = Math.max(8, ih - rim * 2);
  ctx.fillStyle = '#1a1020';
  ctx.fillRect(sx, sy, sw, sh);

  const innerX = sx + 2;
  const innerY = sy + 2;
  const innerW = Math.max(8, sw - 4);
  const innerH = Math.max(8, sh - 4);
  ctx.fillStyle = palette.bg;
  ctx.fillRect(innerX, innerY, innerW, innerH);

  // Matriz de pontos LED (dot-matrix 16-bit) no fundo do painel
  const dotStep = Math.max(6, Math.round(innerH * 0.095));
  const dotSize = Math.max(2, Math.floor(dotStep * 0.36));
  ctx.fillStyle = palette.dotOff;
  for (let dy = innerY + 3; dy < innerY + innerH - 2; dy += dotStep) {
    for (let dx = innerX + 3; dx < innerX + innerW - 2; dx += dotStep) {
      ctx.fillRect(dx, dy, dotSize, dotSize);
    }
  }

  // Faixas finas superior/inferior secundárias
  ctx.fillStyle = palette.secondary;
  ctx.fillRect(innerX, innerY, innerW, 2);
  ctx.fillRect(innerX, innerY + innerH - 2, innerW, 2);

  // LEDs indicadores piscantes nas laterais esquerda/direita
  const sidePad = Math.max(14, Math.round(innerH * 0.22));
  const blink = Math.floor(nowMs / 400) % 2 === 0;
  const led = Math.max(5, Math.round(innerH * 0.11));
  const ledY = Math.round(innerY + (innerH - led) / 2);
  ctx.fillStyle = '#090612';
  ctx.fillRect(innerX, innerY + 2, sidePad, innerH - 4);
  ctx.fillRect(innerX + innerW - sidePad, innerY + 2, sidePad, innerH - 4);
  ctx.fillStyle = blink ? palette.ledA : palette.ledB;
  ctx.fillRect(innerX + Math.round((sidePad - led) / 2), ledY, led, led);
  ctx.fillStyle = blink ? palette.ledB : palette.ledA;
  ctx.fillRect(innerX + innerW - sidePad + Math.round((sidePad - led) / 2), ledY, led, led);

  // Área útil de rolagem horizontal do letreiro
  const viewX = innerX + sidePad + 2;
  const viewY = innerY + 3;
  const viewW = Math.max(12, innerW - (sidePad + 2) * 2);
  const viewH = Math.max(12, innerH - 6);

  ctx.save();
  ctx.beginPath();
  ctx.rect(viewX, viewY, viewW, viewH);
  ctx.clip();

  const fontPx = Math.max(16, Math.min(72, Math.round(viewH * 0.58)));
  ctx.font = `bold ${fontPx}px "Consolas", "Courier New", monospace`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';

  const segment = `${text}   ★   `;
  const measured = typeof ctx.measureText === 'function' ? ctx.measureText(segment).width : segment.length * fontPx * 0.62;
  const segW = Math.max(viewW * 0.45, measured);
  const elapsedSec = Math.max(0, (nowMs - t0) / 1000);
  const offset = (elapsedSec * (w * speedCfg.wPerSec)) % segW;
  const midY = viewY + viewH / 2 + 1;

  for (let drawX = viewX - offset; drawX < viewX + viewW + segW; drawX += segW) {
    // Halo LED suave
    ctx.fillStyle = palette.glow;
    ctx.globalAlpha = 0.28;
    ctx.fillText(segment, drawX - 2, midY);
    ctx.fillText(segment, drawX + 2, midY);
    ctx.globalAlpha = 1;
    // Sombra sólida pixelada + texto LED principal
    ctx.fillStyle = '#05030d';
    ctx.fillText(segment, drawX + 3, midY + 3);
    ctx.fillStyle = palette.text;
    ctx.fillText(segment, drawX, midY);
  }

  ctx.restore();
  ctx.restore();
}

function resolveColorEntry(raw) {
  if (typeof raw === 'string') {
    const clean = raw.trim().toLowerCase();
    const byId = BOARD_COLORS.find((c) => c.id === clean);
    if (byId) return byId;
    const byHex = BOARD_COLORS.find((c) => c.hex.toLowerCase() === clean);
    if (byHex) return byHex;
  }
  return BOARD_COLORS[0];
}

function sanitizeBoardText(raw) {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, '')
    .replace(/\n{4,}/g, '\n\n\n')
    .trim()
    .slice(0, MAX_BOARD_TEXT_LEN);
}

function sanitizeBoardTitle(raw) {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .trim()
    .slice(0, MAX_BOARD_TITLE_LEN);
}

/**
 * Sanitiza especificação de Painel Digital (tema, cor, título, texto, alinhamento, tamanho).
 */
export function sanitizeBoardSpec(spec) {
  const src = spec && typeof spec === 'object' ? spec : {};
  const themeId = typeof src.theme === 'string' && Object.hasOwn(BOARD_THEMES, src.theme.trim().toLowerCase())
    ? src.theme.trim().toLowerCase()
    : 'neon';
  const colorEntry = resolveColorEntry(src.color);
  const align = typeof src.align === 'string' && VALID_ALIGNS.has(src.align.trim().toLowerCase())
    ? src.align.trim().toLowerCase()
    : 'center';
  const size = typeof src.size === 'string' && VALID_SIZES.has(src.size.trim().toLowerCase())
    ? src.size.trim().toLowerCase()
    : 'md';
  const boardId = typeof src.boardId === 'string' && BOARD_ID_RE.test(src.boardId.trim())
    ? src.boardId.trim()
    : '';
  const marquee = Boolean(src.marquee);
  const rawSpeed = typeof src.marqueeSpeed === 'string' ? src.marqueeSpeed.trim().toLowerCase() : 'normal';
  const marqueeSpeed = Object.hasOwn(MARQUEE_SPEEDS, rawSpeed) ? rawSpeed : 'normal';
  return {
    theme: themeId,
    color: colorEntry.id,
    title: sanitizeBoardTitle(src.title),
    text: sanitizeBoardText(src.text),
    align,
    size,
    boardId,
    marquee,
    marqueeSpeed,
  };
}

/**
 * Quebra texto multi-linha respeitando quebras manuais e limite de caracteres por linha.
 */
export function wrapBoardLines(text, maxCharsPerLine = 26) {
  const clean = sanitizeBoardText(text);
  const limit = Math.max(8, Math.floor(Number(maxCharsPerLine) || 26));
  if (!clean) return [''];
  const paragraphs = clean.split('\n');
  const lines = [];
  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) {
      if (lines.length && lines[lines.length - 1] !== '') lines.push('');
      continue;
    }
    const words = trimmed.split(/\s+/);
    let current = '';
    for (const word of words) {
      if (!current) {
        if (word.length <= limit) {
          current = word;
        } else {
          for (let i = 0; i < word.length; i += limit) {
            const slice = word.slice(i, i + limit);
            if (slice.length === limit && i + limit < word.length) lines.push(slice);
            else current = slice;
          }
        }
      } else if (current.length + 1 + word.length <= limit) {
        current = `${current} ${word}`;
      } else {
        lines.push(current);
        if (word.length <= limit) {
          current = word;
        } else {
          current = '';
          for (let i = 0; i < word.length; i += limit) {
            const slice = word.slice(i, i + limit);
            if (slice.length === limit && i + limit < word.length) lines.push(slice);
            else current = slice;
          }
        }
      }
    }
    if (current) lines.push(current);
  }
  return lines.length ? lines : [''];
}

function wrapLinesWithContext(ctx, text, maxWidthPx, fallbackChars) {
  if (!ctx || typeof ctx.measureText !== 'function') {
    return wrapBoardLines(text, fallbackChars);
  }
  const clean = sanitizeBoardText(text);
  if (!clean) return [''];
  const paragraphs = clean.split('\n');
  const lines = [];
  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) {
      if (lines.length && lines[lines.length - 1] !== '') lines.push('');
      continue;
    }
    const words = trimmed.split(/\s+/);
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxWidthPx) {
        current = candidate;
      } else if (!current) {
        let chunk = '';
        for (const ch of word) {
          if (chunk && ctx.measureText(chunk + ch).width > maxWidthPx) {
            lines.push(chunk);
            chunk = ch;
          } else {
            chunk += ch;
          }
        }
        current = chunk;
      } else {
        lines.push(current);
        if (ctx.measureText(word).width <= maxWidthPx) {
          current = word;
        } else {
          let chunk = '';
          for (const ch of word) {
            if (chunk && ctx.measureText(chunk + ch).width > maxWidthPx) {
              lines.push(chunk);
              chunk = ch;
            } else {
              chunk += ch;
            }
          }
          current = chunk;
        }
      }
    }
    if (current) lines.push(current);
  }
  return lines.length ? lines : [''];
}

const SIZE_SPECS = Object.freeze({
  lg: Object.freeze({ fontPx: 44, lineH: 54, maxChars: 20 }),
  md: Object.freeze({ fontPx: 34, lineH: 44, maxChars: 26 }),
  sm: Object.freeze({ fontPx: 26, lineH: 34, maxChars: 34 }),
});

function computeBoardLayout(spec, ctx = null) {
  const width = 720;
  const shadow = 8;
  const border = 6;
  const padX = 36;
  const padY = 28;
  const contentW = width - shadow - border * 2 - padX * 2;
  const hasTitle = Boolean(spec.title);
  const hazardH = spec.theme === 'alert' ? 14 : 0;
  const tapeH = spec.theme === 'note' ? 12 : 0;
  const headerH = hasTitle ? 56 : 0;
  const maxBodyH = 520;

  const order = spec.size === 'lg' ? ['lg', 'md', 'sm'] : spec.size === 'md' ? ['md', 'sm'] : ['sm'];
  let chosen = SIZE_SPECS[order[order.length - 1]];
  let lines = [''];

  for (const key of order) {
    const cfg = SIZE_SPECS[key];
    if (ctx) ctx.font = `bold ${cfg.fontPx}px "Consolas", "Courier New", monospace`;
    const wrapped = wrapLinesWithContext(ctx, spec.text, contentW, cfg.maxChars);
    chosen = cfg;
    lines = wrapped;
    if (wrapped.length * cfg.lineH <= maxBodyH) break;
  }

  const maxLines = Math.max(1, Math.floor(maxBodyH / chosen.lineH));
  if (lines.length > maxLines) {
    lines = lines.slice(0, maxLines);
  }

  const rawHeight = shadow + border * 2 + tapeH + hazardH * 2 + headerH + padY * 2 + lines.length * chosen.lineH;
  const height = Math.max(240, Math.min(680, Math.ceil(rawHeight / 2) * 2));
  return {
    width,
    height,
    aspect: Math.round((width / height) * 10000) / 10000,
    shadow,
    border,
    padX,
    padY,
    contentW,
    hasTitle,
    hazardH,
    tapeH,
    headerH,
    fontPx: chosen.fontPx,
    lineH: chosen.lineH,
    lines,
  };
}

function drawHazardBar(ctx, x, y, w, h, colorA, colorB) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.fillStyle = colorA;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = colorB;
  const stripe = 18;
  for (let sx = -h * 2; sx < w + h * 2; sx += stripe * 2) {
    ctx.beginPath();
    ctx.moveTo(x + sx, y + h);
    ctx.lineTo(x + sx + stripe, y + h);
    ctx.lineTo(x + sx + stripe + h, y);
    ctx.lineTo(x + sx + h, y);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

/**
 * Desenha o Painel Digital 16-bit em um `<canvas>` (usado tanto na prévia quanto na exportação PNG).
 */
export function drawDigitalBoardToCanvas(canvas, rawSpec) {
  const spec = sanitizeBoardSpec(rawSpec);
  const theme = BOARD_THEMES[spec.theme];
  const color = resolveColorEntry(spec.color);
  const ctx = canvas && typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
  const layout = computeBoardLayout(spec, ctx);

  if (canvas) {
    if (canvas.width !== layout.width) canvas.width = layout.width;
    if (canvas.height !== layout.height) canvas.height = layout.height;
  }
  if (!ctx) return { layout, spec };

  const { width, height, shadow, border, padX, headerH, hazardH, tapeH, fontPx, lineH, lines } = layout;
  const boxX = 0;
  const boxY = tapeH;
  const boxW = width - shadow;
  const boxH = height - shadow - tapeH;

  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, width, height);

  // Sombra sólida deslocada 16-bit
  ctx.fillStyle = theme.shadow;
  ctx.fillRect(boxX + shadow, boxY + shadow, boxW, boxH);

  // Contorno externo grosso (#1a1020)
  ctx.fillStyle = '#1a1020';
  ctx.fillRect(boxX, boxY, boxW, boxH);

  const inX = boxX + border;
  const inY = boxY + border;
  const inW = boxW - border * 2;
  const inH = boxH - border * 2;

  if (spec.theme === 'note') {
    // Post-it Pixel em papel colorido vivo + dobra de canto + fita adesiva no topo
    ctx.fillStyle = color.paper;
    ctx.fillRect(inX, inY, inW, inH);

    // Linhas pautadas sutis
    ctx.fillStyle = 'rgba(26, 16, 32, 0.08)';
    for (let ly = inY + headerH + 44; ly < inY + inH - 22; ly += 32) {
      ctx.fillRect(inX + 16, ly, inW - 32, 2);
    }

    // Dobra pixelada no canto inferior direito
    const fold = 30;
    const fx = inX + inW - fold;
    const fy = inY + inH - fold;
    ctx.fillStyle = color.paperShade;
    ctx.fillRect(fx, fy, fold, fold);
    ctx.fillStyle = '#1a1020';
    ctx.fillRect(fx - 4, fy, 4, fold);
    ctx.fillRect(fx, fy - 4, fold, 4);
    ctx.fillStyle = theme.shadow;
    ctx.beginPath();
    ctx.moveTo(fx + fold, fy);
    ctx.lineTo(fx + fold, fy + fold);
    ctx.lineTo(fx, fy + fold);
    ctx.closePath();
    ctx.fill();

    // Fita adesiva pixelada no topo
    const tapeW = 112;
    const tapeX = Math.round(boxX + (boxW - tapeW) / 2);
    ctx.fillStyle = '#1a1020';
    ctx.fillRect(tapeX - 3, 0, tapeW + 6, tapeH + 14);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
    ctx.fillRect(tapeX, 3, tapeW, tapeH + 8);
    ctx.fillStyle = color.hex;
    ctx.fillRect(tapeX, 3, tapeW, 4);
  } else {
    // Fundo do painel escuro
    ctx.fillStyle = theme.bg;
    ctx.fillRect(inX, inY, inW, inH);

    // Moldura interna destacada pela cor escolhida
    const rim = spec.theme === 'arcade' ? 6 : 4;
    ctx.fillStyle = color.hex;
    ctx.fillRect(inX, inY, inW, rim);
    ctx.fillRect(inX, inY + inH - rim, inW, rim);
    ctx.fillRect(inX, inY, rim, inH);
    ctx.fillRect(inX + inW - rim, inY, rim, inH);

    const coreX = inX + rim + 2;
    const coreY = inY + rim + 2;
    const coreW = inW - (rim + 2) * 2;
    const coreH = inH - (rim + 2) * 2;
    ctx.fillStyle = theme.inner;
    ctx.fillRect(coreX, coreY, coreW, coreH);

    if (theme.scanline) {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.16)';
      for (let sy = coreY; sy < coreY + coreH; sy += 6) {
        ctx.fillRect(coreX, sy, coreW, 2);
      }
    }

    if (spec.theme === 'neon') {
      // LEDs nos 4 cantos
      const led = 8;
      ctx.fillStyle = color.hex;
      ctx.fillRect(coreX + 8, coreY + 8, led, led);
      ctx.fillRect(coreX + coreW - 8 - led, coreY + 8, led, led);
      ctx.fillRect(coreX + 8, coreY + coreH - 8 - led, led, led);
      ctx.fillRect(coreX + coreW - 8 - led, coreY + coreH - 8 - led, led, led);
    } else if (spec.theme === 'arcade') {
      // Chanfro superior claro + rebites metálicos nos 4 cantos
      ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
      ctx.fillRect(coreX, coreY, coreW, 4);
      ctx.fillRect(coreX, coreY, 4, coreH);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
      ctx.fillRect(coreX, coreY + coreH - 4, coreW, 4);
      ctx.fillRect(coreX + coreW - 4, coreY, 4, coreH);
      const rivets = [
        [coreX + 10, coreY + 10],
        [coreX + coreW - 20, coreY + 10],
        [coreX + 10, coreY + coreH - 20],
        [coreX + coreW - 20, coreY + coreH - 20],
      ];
      for (const [rx, ry] of rivets) {
        ctx.fillStyle = '#1a1020';
        ctx.fillRect(rx, ry, 10, 10);
        ctx.fillStyle = '#d7e3ff';
        ctx.fillRect(rx + 2, ry + 2, 4, 4);
      }
    } else if (spec.theme === 'alert') {
      drawHazardBar(ctx, coreX, coreY, coreW, hazardH, '#1a1020', color.hex);
      drawHazardBar(ctx, coreX, coreY + coreH - hazardH, coreW, hazardH, '#1a1020', color.hex);
    }
  }

  // Cabeçalho / Título opcional
  const bodyTopStart = inY + (spec.theme === 'alert' ? hazardH + 6 : 6);
  if (layout.hasTitle) {
    const hX = inX + (spec.theme === 'note' ? 0 : 8);
    const hW = inW - (spec.theme === 'note' ? 0 : 16);
    const hY = bodyTopStart;
    ctx.fillStyle = spec.theme === 'note' ? color.paperShade : theme.headerBg;
    ctx.fillRect(hX, hY, hW, headerH - 4);
    ctx.fillStyle = spec.theme === 'note' ? '#1a1020' : color.hex;
    ctx.fillRect(hX, hY + headerH - 4, hW, 4);

    // Marcador pixelado à esquerda do título
    const badgeX = hX + 18;
    const badgeY = hY + Math.round((headerH - 18) / 2);
    ctx.fillStyle = spec.theme === 'note' ? '#1a1020' : color.hex;
    ctx.fillRect(badgeX, badgeY, 14, 14);
    if (spec.theme === 'alert') {
      ctx.fillStyle = '#1a1020';
      ctx.fillRect(badgeX + 5, badgeY + 2, 4, 6);
      ctx.fillRect(badgeX + 5, badgeY + 10, 4, 2);
    }

    ctx.font = 'bold 24px "Consolas", "Courier New", monospace';
    ctx.textBaseline = 'middle';
    ctx.textAlign = spec.align === 'left' ? 'left' : 'center';
    const tx = spec.align === 'left' ? badgeX + 24 : hX + hW / 2;
    const ty = hY + (headerH - 4) / 2;
    if (spec.theme !== 'note') {
      ctx.fillStyle = '#070410';
      ctx.fillText(spec.title.toUpperCase(), tx + 2, ty + 2);
    }
    ctx.fillStyle = spec.theme === 'note' ? color.ink : color.hex;
    ctx.fillText(spec.title.toUpperCase(), tx, ty);
  }

  // Corpo multi-linha centralizado verticalmente na área útil
  const areaTop = bodyTopStart + (layout.hasTitle ? headerH + 6 : 12);
  const areaBottom = inY + inH - (spec.theme === 'alert' ? hazardH + 10 : 14);
  const totalTextH = lines.length * lineH;
  const startY = Math.round(areaTop + Math.max(0, (areaBottom - areaTop - totalTextH) / 2) + lineH * 0.5);

  ctx.font = `bold ${fontPx}px "Consolas", "Courier New", monospace`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = spec.align === 'left' ? 'left' : 'center';
  const textX = spec.align === 'left' ? inX + padX : inX + inW / 2;
  const inkColor = spec.theme === 'note' ? color.ink : theme.text;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line) continue;
    const ly = startY + i * lineH;
    if (spec.theme === 'neon') {
      ctx.fillStyle = color.hex;
      ctx.globalAlpha = 0.28;
      ctx.fillText(line, textX + 2, ly + 2);
      ctx.fillText(line, textX - 2, ly);
      ctx.globalAlpha = 1;
    }
    if (spec.theme !== 'note') {
      ctx.fillStyle = '#070410';
      ctx.fillText(line, textX + 3, ly + 3);
    }
    ctx.fillStyle = inkColor;
    ctx.fillText(line, textX, ly);
  }

  ctx.restore();
  return { layout, spec };
}

// --- Codificador PNG RGBA mínimo sem dependências (fallback para testes Node sem DOM) ---
let crcTable;
function getCrcTable() {
  if (crcTable) return crcTable;
  crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    crcTable[n] = c >>> 0;
  }
  return crcTable;
}

function crc32(bytes) {
  const table = getCrcTable();
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    c = table[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function adler32(bytes) {
  let s1 = 1;
  let s2 = 0;
  for (let i = 0; i < bytes.length; i += 1) {
    s1 = (s1 + bytes[i]) % 65521;
    s2 = (s2 + s1) % 65521;
  }
  return ((s2 << 16) | s1) >>> 0;
}

function pngChunk(type, payload) {
  const chunk = new Uint8Array(12 + payload.length);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, payload.length, false);
  for (let i = 0; i < 4; i += 1) chunk[4 + i] = type.charCodeAt(i);
  chunk.set(payload, 8);
  view.setUint32(8 + payload.length, crc32(chunk.subarray(4, 8 + payload.length)), false);
  return chunk;
}

function encodeRgbaToPngBlob(width, height, rgba) {
  const stride = width * 4;
  const raw = new Uint8Array((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (stride + 1)] = 0;
    raw.set(rgba.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
  }
  const maxBlock = 65535;
  const blockCount = Math.max(1, Math.ceil(raw.length / maxBlock));
  const zlib = new Uint8Array(2 + raw.length + blockCount * 5 + 4);
  zlib[0] = 0x78;
  zlib[1] = 0x01;
  let pos = 2;
  for (let off = 0; off < raw.length; off += maxBlock) {
    const len = Math.min(maxBlock, raw.length - off);
    const last = off + len >= raw.length ? 1 : 0;
    zlib[pos] = last;
    zlib[pos + 1] = len & 0xff;
    zlib[pos + 2] = (len >>> 8) & 0xff;
    const nlen = (~len) & 0xffff;
    zlib[pos + 3] = nlen & 0xff;
    zlib[pos + 4] = (nlen >>> 8) & 0xff;
    zlib.set(raw.subarray(off, off + len), pos + 5);
    pos += 5 + len;
  }
  const zView = new DataView(zlib.buffer);
  zView.setUint32(pos, adler32(raw), false);

  const sig = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = new Uint8Array(13);
  const ihdrView = new DataView(ihdr.buffer);
  ihdrView.setUint32(0, width, false);
  ihdrView.setUint32(4, height, false);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const c1 = pngChunk('IHDR', ihdr);
  const c2 = pngChunk('IDAT', zlib);
  const c3 = pngChunk('IEND', new Uint8Array(0));
  const out = new Uint8Array(sig.length + c1.length + c2.length + c3.length);
  let p = 0;
  for (const part of [sig, c1, c2, c3]) {
    out.set(part, p);
    p += part.length;
  }
  return new Blob([out], { type: 'image/png' });
}

function hexToRgb(hex) {
  const clean = String(hex || '#121b3a').replace('#', '');
  const n = parseInt(clean.length === 3 ? clean.replace(/(.)/g, '$1$1') : clean, 16);
  if (!Number.isFinite(n)) return [18, 27, 58];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function renderHeadlessFallbackPng(spec, layout) {
  const { width, height } = layout;
  const theme = BOARD_THEMES[spec.theme];
  const color = resolveColorEntry(spec.color);
  const bg = hexToRgb(spec.theme === 'note' ? color.paper : theme.inner);
  const accent = hexToRgb(color.hex);
  const borderRgb = [26, 16, 32];
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    const isBorder = y < 6 || y >= height - 6;
    const isAccent = !isBorder && (y < 10 || y >= height - 10);
    for (let x = 0; x < width; x += 1) {
      const idx = (y * width + x) * 4;
      const col = (isBorder || x < 6 || x >= width - 6)
        ? borderRgb
        : (isAccent || x < 10 || x >= width - 10) ? accent : bg;
      rgba[idx] = col[0];
      rgba[idx + 1] = col[1];
      rgba[idx + 2] = col[2];
      rgba[idx + 3] = 255;
    }
  }
  return encodeRgbaToPngBlob(width, height, rgba);
}

/**
 * Renderiza Painel Digital em PNG nítido 16-bit e retorna `{ blob, width, height, aspect, spec }`.
 */
export async function renderDigitalBoardBlob(rawSpec, options = {}) {
  const spec = sanitizeBoardSpec(rawSpec);
  const canvas = typeof options.createCanvas === 'function'
    ? options.createCanvas()
    : typeof document !== 'undefined' && typeof document.createElement === 'function'
      ? document.createElement('canvas')
      : null;

  if (spec.marquee) {
    const widget = buildMarqueeWidget(spec, options.nowMs ?? Date.now());
    const width = 720;
    const height = 180;
    const aspect = 4;
    if (canvas && typeof canvas.getContext === 'function') {
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (ctx) drawDigitalBoardMarqueeFrame(ctx, width, height, widget, widget.t0);
      let blob = null;
      if (typeof canvas.toBlob === 'function') {
        blob = await new Promise((resolve) => canvas.toBlob((result) => resolve(result || null), 'image/png'));
      } else if (typeof canvas.convertToBlob === 'function') {
        blob = await canvas.convertToBlob({ type: 'image/png' });
      }
      if (blob) return { blob, width, height, aspect, spec, widget };
    }
    return {
      blob: renderHeadlessFallbackPng(spec, { width, height }),
      width,
      height,
      aspect,
      spec,
      widget,
    };
  }

  if (canvas && typeof canvas.getContext === 'function') {
    const { layout } = drawDigitalBoardToCanvas(canvas, spec);
    let blob = null;
    if (typeof canvas.toBlob === 'function') {
      blob = await new Promise((resolve) => {
        canvas.toBlob((result) => resolve(result || null), 'image/png');
      });
    } else if (typeof canvas.convertToBlob === 'function') {
      blob = await canvas.convertToBlob({ type: 'image/png' });
    }
    if (blob) {
      return {
        blob,
        width: layout.width,
        height: layout.height,
        aspect: layout.aspect,
        spec,
      };
    }
    return {
      blob: renderHeadlessFallbackPng(spec, layout),
      width: layout.width,
      height: layout.height,
      aspect: layout.aspect,
      spec,
    };
  }

  const layout = computeBoardLayout(spec, null);
  return {
    blob: renderHeadlessFallbackPng(spec, layout),
    width: layout.width,
    height: layout.height,
    aspect: layout.aspect,
    spec,
  };
}

// --- Registro leve em memória de sessão para detectar Painéis Digitais no palco e permitir edição ✎ ---
const boardSpecRegistry = new Map();

export function rememberBoardSpec(key, spec) {
  if (key == null) return null;
  const k = String(key).trim();
  if (!k || !spec || typeof spec !== 'object') return null;
  const clean = sanitizeBoardSpec(spec);
  if (boardSpecRegistry.has(k)) boardSpecRegistry.delete(k);
  boardSpecRegistry.set(k, clean);
  while (boardSpecRegistry.size > MAX_BOARD_REGISTRY) {
    const oldest = boardSpecRegistry.keys().next().value;
    boardSpecRegistry.delete(oldest);
  }
  return { ...clean };
}

export function getBoardSpec(key) {
  if (key == null) return null;
  const k = String(key).trim();
  if (!k) return null;
  const found = boardSpecRegistry.get(k);
  return found ? { ...found } : null;
}

export function forgetBoardSpec(key) {
  if (key == null) return false;
  return boardSpecRegistry.delete(String(key).trim());
}

export function clearBoardSpecs() {
  boardSpecRegistry.clear();
}

// --- Interface DOM imperativa segura para embutir em stage-media-tray ou abrir como modal de edição ---
function makeEl(doc, tag, className, text) {
  const el = doc.createElement(tag);
  if (className) el.className = className;
  if (text != null) el.textContent = text;
  return el;
}

function makeBtn(doc, className, text, onClick, label) {
  const btn = makeEl(doc, 'button', className, text);
  btn.type = 'button';
  if (label) {
    btn.title = label;
    btn.setAttribute('aria-label', label);
  }
  btn.addEventListener('click', onClick);
  return btn;
}

export function createDigitalBoardPane({
  onPlace = null,
  onSave = null,
  initialSpec = null,
  onCancelEdit = null,
  onNotice = null,
} = {}) {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
    return null;
  }

  const doc = document;
  const isEditing = Boolean(initialSpec && typeof initialSpec === 'object');
  const state = sanitizeBoardSpec(initialSpec || {
    theme: 'neon',
    color: 'amarelo',
    title: '',
    text: '',
    align: 'center',
    size: 'md',
  });

  const root = makeEl(doc, 'div', 'sdb-pane');
  root.setAttribute('role', 'region');
  root.setAttribute('aria-label', isEditing ? 'Editar Painel Digital' : 'Criar Painel Digital');

  if (isEditing) {
    const editHead = makeEl(doc, 'div', 'sdb-edit-head');
    editHead.append(makeEl(doc, 'strong', 'sdb-edit-title', '✎ Editar Painel Digital'));
    if (typeof onCancelEdit === 'function') {
      editHead.append(makeBtn(doc, 'sdb-cancel-x', '×', () => onCancelEdit(), 'Cancelar edição'));
    }
    root.append(editHead);
  }

  // Prévia ao vivo 16-bit
  const previewWrap = makeEl(doc, 'div', 'sdb-preview-wrap');
  const previewCanvas = makeEl(doc, 'canvas', 'sdb-preview-canvas');
  previewCanvas.width = 720;
  previewCanvas.height = 280;
  previewCanvas.setAttribute('aria-label', 'Prévia do painel digital');
  previewWrap.append(previewCanvas);

  // Temas (4)
  const themeGroup = makeEl(doc, 'div', 'sdb-themes');
  themeGroup.setAttribute('role', 'group');
  themeGroup.setAttribute('aria-label', 'Estilo do painel');
  const themeBtns = new Map();
  for (const theme of Object.values(BOARD_THEMES)) {
    const btn = makeBtn(doc, 'sdb-theme-btn', theme.label, () => {
      state.theme = theme.id;
      syncControls();
      schedulePreview();
    }, `Estilo ${theme.label}`);
    btn.dataset.boardTheme = theme.id;
    themeBtns.set(theme.id, btn);
    themeGroup.append(btn);
  }

  // Cores (6) + Alinhamento + Tamanho
  const styleBar = makeEl(doc, 'div', 'sdb-style-bar');
  const colorsGroup = makeEl(doc, 'div', 'sdb-colors');
  colorsGroup.setAttribute('role', 'group');
  colorsGroup.setAttribute('aria-label', 'Cor do painel');
  const colorBtns = new Map();
  for (const col of BOARD_COLORS) {
    const btn = makeBtn(doc, 'sdb-color-btn', '', () => {
      state.color = col.id;
      syncControls();
      schedulePreview();
    }, `Cor ${col.label}`);
    btn.dataset.boardColor = col.id;
    btn.style.setProperty('--sdb-swatch', col.hex);
    colorBtns.set(col.id, btn);
    colorsGroup.append(btn);
  }

  const miniGroup = makeEl(doc, 'div', 'sdb-mini-group');
  const alignBtns = new Map();
  for (const [id, label, icon] of [['center', 'Centralizar texto', '≡'], ['left', 'Alinhar à esquerda', '☰']]) {
    const btn = makeBtn(doc, 'sdb-mini-btn', icon, () => {
      state.align = id;
      syncControls();
      schedulePreview();
    }, label);
    alignBtns.set(id, btn);
    miniGroup.append(btn);
  }
  const sizeBtns = new Map();
  for (const [id, text, label] of [['sm', 'P', 'Fonte pequena'], ['md', 'M', 'Fonte média'], ['lg', 'G', 'Fonte grande']]) {
    const btn = makeBtn(doc, 'sdb-mini-btn', text, () => {
      state.size = id;
      syncControls();
      schedulePreview();
    }, label);
    sizeBtns.set(id, btn);
    miniGroup.append(btn);
  }
  styleBar.append(colorsGroup, miniGroup);

  // Modo Letreiro LED Rolante (Marquee) + Velocidade
  const marqueeBar = makeEl(doc, 'div', 'sdb-marquee-bar');
  const marqueeLabel = makeEl(doc, 'label', 'sdb-marquee-toggle');
  const marqueeCheck = makeEl(doc, 'input', 'sdb-marquee-check');
  marqueeCheck.type = 'checkbox';
  marqueeCheck.checked = Boolean(state.marquee);
  marqueeCheck.setAttribute('aria-label', 'Ativar Letreiro LED Rolante');
  marqueeLabel.append(marqueeCheck, makeEl(doc, 'span', '', '📡 Letreiro LED Rolante (Marquee)'));

  const speedGroup = makeEl(doc, 'div', 'sdb-marquee-speeds');
  speedGroup.setAttribute('role', 'group');
  speedGroup.setAttribute('aria-label', 'Velocidade do letreiro');
  const speedBtns = new Map();
  for (const cfg of Object.values(MARQUEE_SPEEDS)) {
    const btn = makeBtn(doc, 'sdb-speed-btn', cfg.label, () => {
      state.marqueeSpeed = cfg.id;
      syncControls();
      schedulePreview();
    }, `Velocidade ${cfg.label}`);
    speedBtns.set(cfg.id, btn);
    speedGroup.append(btn);
  }
  marqueeBar.append(marqueeLabel, speedGroup);

  // Campos Título opcional + Mensagem (200 chars)
  const titleInput = makeEl(doc, 'input', 'sdb-title-input');
  titleInput.type = 'text';
  titleInput.maxLength = MAX_BOARD_TITLE_LEN;
  titleInput.value = state.title;
  titleInput.placeholder = 'Título opcional (ex: PLACAR, AVISO, PAUSA)...';
  titleInput.setAttribute('aria-label', 'Título opcional do painel');

  const textWrap = makeEl(doc, 'div', 'sdb-text-wrap');
  const textArea = makeEl(doc, 'textarea', 'sdb-text-input');
  textArea.maxLength = MAX_BOARD_TEXT_LEN;
  textArea.rows = 3;
  textArea.value = state.text;
  textArea.placeholder = 'Escreva seu recado, placar ou aviso na tela (até 200 caracteres)...';
  textArea.setAttribute('aria-label', 'Texto do painel digital');

  const counter = makeEl(doc, 'span', 'sdb-counter', `${state.text.length} / ${MAX_BOARD_TEXT_LEN}`);
  textWrap.append(textArea, counter);

  // Barra de ações
  const actions = makeEl(doc, 'div', 'sdb-actions');
  let busy = false;

  async function buildAndDispatch(handler, emptyFallbackMsg) {
    if (busy || typeof handler !== 'function') return;
    const clean = sanitizeBoardSpec(state);
    if (!clean.text && !clean.title) {
      onNotice?.(emptyFallbackMsg);
      textArea.focus?.();
      return;
    }
    busy = true;
    placeBtn.disabled = true;
    if (saveBtn) saveBtn.disabled = true;
    try {
      const rendered = await renderDigitalBoardBlob(clean);
      const title = clean.title || clean.text.split('\n')[0].slice(0, 36) || 'Painel Digital';
      await handler({
        ...rendered,
        title,
        boardSpec: rendered.spec,
        widget: rendered.widget ?? null,
      });
    } catch {
      onNotice?.('Não foi possível gerar o painel digital.');
    } finally {
      busy = false;
      placeBtn.disabled = false;
      if (saveBtn) saveBtn.disabled = false;
    }
  }

  const placeBtn = makeBtn(
    doc,
    'sdb-btn sdb-btn-primary',
    isEditing ? '✓ Atualizar na Tela' : '▶ Jogar na Tela',
    () => buildAndDispatch(onPlace, 'Digite o texto do painel antes de enviar.'),
    isEditing ? 'Atualizar painel na tela' : 'Jogar painel digital na tela',
  );
  actions.append(placeBtn);

  let saveBtn = null;
  if (typeof onSave === 'function') {
    saveBtn = makeBtn(
      doc,
      'sdb-btn sdb-btn-secondary',
      '★ Salvar em Minhas',
      () => buildAndDispatch(onSave, 'Digite o texto do painel antes de salvar.'),
      'Salvar painel em Minhas',
    );
    actions.append(saveBtn);
  }

  if (typeof onCancelEdit === 'function') {
    actions.append(makeBtn(doc, 'sdb-btn sdb-btn-ghost', 'Cancelar', () => onCancelEdit(), 'Cancelar edição'));
  }

  root.append(previewWrap, themeGroup, styleBar, marqueeBar, titleInput, textWrap, actions);

  let previewTimer = null;
  let marqueeRaf = null;
  let marqueePreviewStart = Date.now();
  const previewCtx = previewCanvas.getContext('2d');

  function stopMarqueePreview() {
    if (marqueeRaf) {
      cancelAnimationFrame(marqueeRaf);
      marqueeRaf = null;
    }
  }

  function renderMarqueeTick() {
    marqueeRaf = null;
    if (!state.marquee || !root.isConnected || !previewCtx) return;
    if (previewCanvas.width !== 720) previewCanvas.width = 720;
    if (previewCanvas.height !== 180) previewCanvas.height = 180;
    const previewWidget = buildMarqueeWidget({
      ...state,
      text: state.text || (state.title ? '' : 'LETREIRO LED AO VIVO NO KAMIHUB'),
    }, marqueePreviewStart);
    drawDigitalBoardMarqueeFrame(previewCtx, 720, 180, previewWidget, Date.now());
    marqueeRaf = requestAnimationFrame(renderMarqueeTick);
  }

  function renderPreview() {
    previewTimer = null;
    if (state.marquee) {
      if (!marqueeRaf && previewCtx) {
        if (previewCanvas.width !== 720) previewCanvas.width = 720;
        if (previewCanvas.height !== 180) previewCanvas.height = 180;
        const previewWidget = buildMarqueeWidget({
          ...state,
          text: state.text || (state.title ? '' : 'LETREIRO LED AO VIVO NO KAMIHUB'),
        }, marqueePreviewStart);
        drawDigitalBoardMarqueeFrame(previewCtx, 720, 180, previewWidget, Date.now());
        if (root.isConnected) marqueeRaf = requestAnimationFrame(renderMarqueeTick);
      }
      return;
    }
    stopMarqueePreview();
    const previewSpec = {
      ...state,
      text: state.text || (state.title ? '' : 'Digite sua mensagem aqui...'),
    };
    drawDigitalBoardToCanvas(previewCanvas, previewSpec);
  }

  function schedulePreview() {
    if (previewTimer) return;
    previewTimer = setTimeout(renderPreview, 32);
  }

  function syncControls() {
    for (const [id, btn] of themeBtns) btn.setAttribute('aria-pressed', String(state.theme === id));
    for (const [id, btn] of colorBtns) btn.setAttribute('aria-pressed', String(state.color === id));
    for (const [id, btn] of alignBtns) btn.setAttribute('aria-pressed', String(state.align === id));
    for (const [id, btn] of sizeBtns) btn.setAttribute('aria-pressed', String(state.size === id));
    marqueeCheck.checked = Boolean(state.marquee);
    speedGroup.hidden = !state.marquee;
    for (const [id, btn] of speedBtns) btn.setAttribute('aria-pressed', String(state.marqueeSpeed === id));
    counter.textContent = `${state.text.length} / ${MAX_BOARD_TEXT_LEN}`;
  }

  marqueeCheck.addEventListener('change', () => {
    state.marquee = marqueeCheck.checked;
    marqueePreviewStart = Date.now();
    syncControls();
    renderPreview();
  });

  // Retoma a animação do marquee quando montado no DOM
  const marqueeKick = setInterval(() => {
    if (state.marquee && root.isConnected && !marqueeRaf) renderMarqueeTick();
  }, 220);

  titleInput.addEventListener('input', () => {
    state.title = sanitizeBoardTitle(titleInput.value);
    schedulePreview();
  });

  textArea.addEventListener('input', () => {
    state.text = sanitizeBoardText(textArea.value);
    counter.textContent = `${state.text.length} / ${MAX_BOARD_TEXT_LEN}`;
    schedulePreview();
  });

  // Ctrl+Enter envia rápido
  const onFormKeydown = (ev) => {
    if ((ev.ctrlKey || ev.metaKey) && ev.key === 'Enter') {
      ev.preventDefault();
      placeBtn.click();
    } else if (ev.key === 'Escape' && typeof onCancelEdit === 'function') {
      ev.preventDefault();
      ev.stopPropagation();
      onCancelEdit();
    }
  };
  root.addEventListener('keydown', onFormKeydown);

  syncControls();
  renderPreview();

  root.getSpec = () => sanitizeBoardSpec(state);
  root.setSpec = (next) => {
    Object.assign(state, sanitizeBoardSpec(next));
    titleInput.value = state.title;
    textArea.value = state.text;
    syncControls();
    renderPreview();
  };
  root.destroy = () => {
    stopMarqueePreview();
    clearInterval(marqueeKick);
    if (previewTimer) {
      clearTimeout(previewTimer);
      previewTimer = null;
    }
    root.removeEventListener('keydown', onFormKeydown);
  };

  return root;
}
