// Molduras 16-bit em 1 clique para mídias do palco e projeção "Ver no jogo" (KamiHub v1.8.0)
// Contrato puro sem dependências externas; desenha molduras pixel-art sobre qualquer canvas 2D.

export const STAGE_FRAMES = Object.freeze(['none', 'polaroid', 'gold', 'crt', 'neon']);

export const STAGE_FRAME_META = Object.freeze({
  none: Object.freeze({
    id: 'none',
    label: 'Sem moldura',
    shortLabel: 'Sem',
    icon: '□',
    accent: '#5ce1e6',
    secondary: '#34447d',
    bg: 'transparent',
  }),
  polaroid: Object.freeze({
    id: 'polaroid',
    label: 'Polaroid Retrô',
    shortLabel: 'Polaroid',
    icon: '📷',
    accent: '#faf3e4',
    secondary: '#d8ccb8',
    bg: '#faf3e4',
  }),
  gold: Object.freeze({
    id: 'gold',
    label: 'Ouro 16-bit',
    shortLabel: 'Ouro',
    icon: '👑',
    accent: '#ffd23c',
    secondary: '#9c6314',
    bg: '#5c3409',
  }),
  crt: Object.freeze({
    id: 'crt',
    label: 'TV CRT 90s',
    shortLabel: 'CRT',
    icon: '📺',
    accent: '#48d964',
    secondary: '#3c445c',
    bg: '#232838',
  }),
  neon: Object.freeze({
    id: 'neon',
    label: 'Arcade Neon',
    shortLabel: 'Neon',
    icon: '⚡',
    accent: '#ff3dc8',
    secondary: '#00f0ff',
    bg: '#0b0620',
  }),
});

export function validStageFrame(value) {
  return typeof value === 'string' && STAGE_FRAMES.includes(value);
}

export function normalizeStageFrame(value) {
  if (typeof value !== 'string') return 'none';
  const clean = value.trim().toLowerCase();
  return STAGE_FRAMES.includes(clean) ? clean : 'none';
}

export function nextStageFrame(value) {
  const current = normalizeStageFrame(value);
  const idx = STAGE_FRAMES.indexOf(current);
  return STAGE_FRAMES[(idx + 1) % STAGE_FRAMES.length];
}

function sanitizeCaption(caption) {
  if (typeof caption !== 'string') return '';
  return caption
    .replace(/[\u0000-\u001F\u007F<>]/g, '')
    .trim()
    .slice(0, 26);
}

function drawPixelRectOutline(ctx, x, y, w, h, t, color) {
  if (t <= 0 || w <= 0 || h <= 0) return;
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, t);
  ctx.fillRect(x, y + h - t, w, t);
  ctx.fillRect(x, y, t, h);
  ctx.fillRect(x + w - t, y, t, h);
}

/**
 * Desenha a moldura 16-bit escolhida sobre um canvas 2D de dimensões (w, h).
 * Usado na projeção "Ver no jogo" (antes da rotação/espelhamento) e em prévias.
 */
export function drawStageFrameOverlay(ctx, w, h, rawFrame, caption = '') {
  const frame = normalizeStageFrame(rawFrame);
  if (frame === 'none' || !ctx || !(w > 0 && h > 0)) return;

  const minDim = Math.min(w, h);
  const u = Math.max(2, Math.round(minDim * 0.015));

  ctx.save();
  ctx.imageSmoothingEnabled = false;

  if (frame === 'polaroid') {
    const side = Math.max(6, Math.round(minDim * 0.055));
    const top = side;
    const chin = Math.max(18, Math.round(h * 0.165));
    const ink = '#1a1020';

    // Bordas de papel Polaroid (laterais, topo e base larga para legenda)
    ctx.fillStyle = '#faf3e4';
    ctx.fillRect(0, 0, w, top);
    ctx.fillRect(0, 0, side, h);
    ctx.fillRect(w - side, 0, side, h);
    ctx.fillRect(0, h - chin, w, chin);

    // Sombreamento sutil do papel na base e borda direita
    ctx.fillStyle = '#dfd3be';
    ctx.fillRect(u, h - u * 2, w - u * 2, u);
    ctx.fillRect(w - u * 2, u, u, h - u * 2);

    // Recuo escuro em torno da foto interna
    const photoW = Math.max(2, w - side * 2);
    const photoH = Math.max(2, h - top - chin);
    drawPixelRectOutline(ctx, side - Math.max(1, Math.floor(u * 0.6)), top - Math.max(1, Math.floor(u * 0.6)),
      photoW + Math.max(2, Math.floor(u * 1.2)), photoH + Math.max(2, Math.floor(u * 1.2)),
      Math.max(1, Math.floor(u * 0.7)), '#33283c');

    // Contorno externo grosso 16-bit
    drawPixelRectOutline(ctx, 0, 0, w, h, u, ink);

    // Faixa de legenda no rodapé da Polaroid
    const labelText = sanitizeCaption(caption) || 'KAMIHUB ★';
    const fontPx = Math.max(10, Math.min(24, Math.round(chin * 0.52)));
    ctx.font = `bold ${fontPx}px "Consolas", "Courier New", monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const stripY = h - chin + Math.round((chin - u) / 2);

    // Micro detalhe retrô nos cantos da legenda
    const dotSize = Math.max(2, Math.round(u * 0.9));
    ctx.fillStyle = '#c94a5a';
    ctx.fillRect(side + u, stripY - Math.floor(dotSize / 2), dotSize, dotSize);
    ctx.fillRect(w - side - u - dotSize, stripY - Math.floor(dotSize / 2), dotSize, dotSize);

    ctx.fillStyle = '#24182e';
    ctx.fillText(labelText, Math.round(w / 2), stripY, Math.max(20, w - side * 2 - dotSize * 4));
  } else if (frame === 'gold') {
    const outerT = Math.max(6, Math.round(minDim * 0.055));
    const innerEdge = outerT + u;

    // Contorno externo preto
    drawPixelRectOutline(ctx, 0, 0, w, h, u, '#1a1020');

    // Corpo principal dourado
    drawPixelRectOutline(ctx, u, u, w - u * 2, h - u * 2, outerT - u, '#e8a822');

    // Chanfro superior/esquerdo brilhante e inferior/direito sombreado
    const bevel = Math.max(2, Math.round(u * 0.85));
    ctx.fillStyle = '#fff5ad';
    ctx.fillRect(u, u, w - u * 2, bevel);
    ctx.fillRect(u, u, bevel, h - u * 2);

    ctx.fillStyle = '#8a520c';
    ctx.fillRect(u, h - u - bevel, w - u * 2, bevel);
    ctx.fillRect(w - u - bevel, u, bevel, h - u * 2);

    // Sulco escuro interno + segundo filete dourado 16-bit
    drawPixelRectOutline(ctx, outerT, outerT, w - outerT * 2, h - outerT * 2, u, '#2c1706');
    const rim2 = Math.max(2, Math.round(u * 0.9));
    drawPixelRectOutline(ctx, innerEdge, innerEdge, w - innerEdge * 2, h - innerEdge * 2, rim2, '#ffd23c');
    drawPixelRectOutline(ctx, innerEdge + rim2, innerEdge + rim2,
      w - (innerEdge + rim2) * 2, h - (innerEdge + rim2) * 2, Math.max(1, Math.floor(u * 0.6)), '#1a1020');

    // Ornamentos centrais nos 4 lados
    const midBar = Math.max(6, Math.round(outerT * 1.1));
    ctx.fillStyle = '#fff5ad';
    ctx.fillRect(Math.round(w / 2 - midBar / 2), u + 1, midBar, bevel);
    ctx.fillRect(Math.round(w / 2 - midBar / 2), h - outerT + 1, midBar, bevel);
    ctx.fillRect(u + 1, Math.round(h / 2 - midBar / 2), bevel, midBar);
    ctx.fillRect(w - outerT + 1, Math.round(h / 2 - midBar / 2), bevel, midBar);

    // 4 medalhões com gemas ciano nos cantos
    const gemBox = Math.max(8, Math.round(outerT * 1.45));
    const corners = [
      [u, u],
      [w - u - gemBox, u],
      [u, h - u - gemBox],
      [w - u - gemBox, h - u - gemBox],
    ];
    for (const [cx, cy] of corners) {
      ctx.fillStyle = '#1a1020';
      ctx.fillRect(cx, cy, gemBox, gemBox);
      ctx.fillStyle = '#ffd23c';
      ctx.fillRect(cx + 1, cy + 1, gemBox - 2, gemBox - 2);
      const pad = Math.max(2, Math.round(gemBox * 0.24));
      ctx.fillStyle = '#1a1020';
      ctx.fillRect(cx + pad - 1, cy + pad - 1, gemBox - (pad - 1) * 2, gemBox - (pad - 1) * 2);
      ctx.fillStyle = '#38d9f0';
      ctx.fillRect(cx + pad, cy + pad, gemBox - pad * 2, gemBox - pad * 2);
      const glint = Math.max(2, Math.round((gemBox - pad * 2) * 0.4));
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(cx + pad, cy + pad, glint, glint);
    }
  } else if (frame === 'crt') {
    const bezel = Math.max(7, Math.round(minDim * 0.06));
    const botBezel = Math.max(bezel + 4, Math.round(minDim * 0.09));

    // Scanlines sutis e reflexo de vidro sobre a área da tela CRT
    const screenX = bezel;
    const screenY = bezel;
    const screenW = Math.max(2, w - bezel * 2);
    const screenH = Math.max(2, h - bezel - botBezel);

    ctx.fillStyle = 'rgba(0, 0, 0, 0.2)';
    const step = Math.max(3, Math.round(minDim * 0.018));
    for (let sy = screenY; sy < screenY + screenH; sy += step) {
      ctx.fillRect(screenX, sy, screenW, 1);
    }

    // Brilho curvo de vidro pixelado no canto superior esquerdo
    const glintLen = Math.max(8, Math.round(Math.min(screenW, screenH) * 0.14));
    ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.fillRect(screenX + u * 2, screenY + u * 2, glintLen, Math.max(2, Math.round(u * 0.8)));
    ctx.fillRect(screenX + u * 2, screenY + u * 2, Math.max(2, Math.round(u * 0.8)), Math.round(glintLen * 0.6));

    // Carcaça escura de TV CRT anos 90
    ctx.fillStyle = '#2a3042';
    ctx.fillRect(0, 0, w, bezel);
    ctx.fillRect(0, 0, bezel, h);
    ctx.fillRect(w - bezel, 0, bezel, h);
    ctx.fillRect(0, h - botBezel, w, botBezel);

    // Chanfros plásticos 16-bit da carcaça
    ctx.fillStyle = '#47516e';
    ctx.fillRect(u, u, w - u * 2, Math.max(2, u));
    ctx.fillRect(u, u, Math.max(2, u), h - u * 2);
    ctx.fillStyle = '#151924';
    ctx.fillRect(u, h - u * 2, w - u * 2, Math.max(2, u));
    ctx.fillRect(w - u * 2, u, Math.max(2, u), h - u * 2);

    // Moldura interna recuada do tubo + cantos escalonados
    drawPixelRectOutline(ctx, screenX - u, screenY - u, screenW + u * 2, screenH + u * 2, u, '#10131c');
    const notch = Math.max(3, Math.round(u * 1.4));
    ctx.fillStyle = '#10131c';
    ctx.fillRect(screenX, screenY, notch, notch);
    ctx.fillRect(screenX + screenW - notch, screenY, notch, notch);
    ctx.fillRect(screenX, screenY + screenH - notch, notch, notch);
    ctx.fillRect(screenX + screenW - notch, screenY + screenH - notch, notch, notch);

    // Contorno externo preto
    drawPixelRectOutline(ctx, 0, 0, w, h, u, '#0d0f17');

    // LED verde de energia + grade de alto-falante no rodapé direito
    const ledSize = Math.max(4, Math.round(botBezel * 0.42));
    const ledX = w - bezel - ledSize - u;
    const ledY = h - Math.round((botBezel + ledSize) / 2);
    ctx.fillStyle = '#0d0f17';
    ctx.fillRect(ledX - 1, ledY - 1, ledSize + 2, ledSize + 2);
    ctx.fillStyle = '#48d964';
    ctx.fillRect(ledX, ledY, ledSize, ledSize);
    ctx.fillStyle = '#d4ffe0';
    ctx.fillRect(ledX, ledY, Math.max(2, Math.floor(ledSize / 2)), Math.max(2, Math.floor(ledSize / 2)));

    // 3 fendas do alto-falante ao lado esquerdo do LED
    const slitH = Math.max(2, Math.round(ledSize * 0.8));
    const slitW = Math.max(2, Math.round(u * 0.8));
    ctx.fillStyle = '#10131c';
    for (let i = 0; i < 3; i += 1) {
      ctx.fillRect(ledX - (i + 2) * (slitW * 2), ledY + Math.round((ledSize - slitH) / 2), slitW, slitH);
    }

    // Etiqueta discreta no rodapé esquerdo
    ctx.fillStyle = '#6c7799';
    ctx.fillRect(bezel, ledY + Math.round(ledSize / 2) - 1, Math.max(12, Math.round(w * 0.12)), Math.max(2, Math.round(u * 0.7)));
  } else if (frame === 'neon') {
    const rim = Math.max(3, Math.round(minDim * 0.024));
    const gap = Math.max(2, Math.round(rim * 0.7));

    // Halo escuro de contraste externo
    drawPixelRectOutline(ctx, 0, 0, w, h, u, '#09061a');

    // Moldura dupla Neon Magenta (externa) + Ciano (interna)
    drawPixelRectOutline(ctx, u, u, w - u * 2, h - u * 2, rim, '#ff3dc8');
    drawPixelRectOutline(ctx, u + rim, u + rim, w - (u + rim) * 2, h - (u + rim) * 2, gap, '#130b2e');
    const cOff = u + rim + gap;
    const cRim = Math.max(2, Math.round(rim * 0.75));
    drawPixelRectOutline(ctx, cOff, cOff, w - cOff * 2, h - cOff * 2, cRim, '#00f0ff');

    // Cantoneiras pixeladas L brilhantes em ciano/branco nos 4 cantos
    const arm = Math.max(12, Math.round(minDim * 0.13));
    const thick = Math.max(4, rim + 2);
    const paintCorner = (x, y, dx, dy, col) => {
      ctx.fillStyle = col;
      ctx.fillRect(dx > 0 ? x : x - arm, y, arm, thick);
      ctx.fillRect(x, dy > 0 ? y : y - arm, thick, arm);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(dx > 0 ? x + 1 : x - thick + 1, dy > 0 ? y + 1 : y - thick + 1,
        Math.max(2, thick - 2), Math.max(2, thick - 2));
    };
    paintCorner(u, u, 1, 1, '#00f0ff');
    paintCorner(w - u, u, -1, 1, '#ff3dc8');
    paintCorner(u, h - u, 1, -1, '#ff3dc8');
    paintCorner(w - u, h - u, -1, -1, '#00f0ff');

    // Pontos de energia arcade no meio das bordas
    const pip = Math.max(4, rim + 1);
    ctx.fillStyle = '#ffd23c';
    ctx.fillRect(Math.round(w / 2 - pip / 2), u, pip, rim);
    ctx.fillRect(Math.round(w / 2 - pip / 2), h - u - rim, pip, rim);
    ctx.fillRect(u, Math.round(h / 2 - pip / 2), rim, pip);
    ctx.fillRect(w - u - rim, Math.round(h / 2 - pip / 2), rim, pip);
  }

  ctx.restore();
}
