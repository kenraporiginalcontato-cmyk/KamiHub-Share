// Dado (D6 / D20), Moeda e Mini-Roleta 16-bit Flutuante Sincronizada (KamiHub v1.8.0)
// PRNG determinístico por seed: todos os peers e "Ver no jogo" veem exatamente o mesmo giro e resultado!

export const RNG_MODES = Object.freeze(['d6', 'd20', 'coin', 'wheel']);
export const DEFAULT_WHEEL_OPTIONS = Object.freeze(['Jogo 1', 'Jogo 2', 'Filme', 'Co-op']);
export const MAX_WHEEL_OPTIONS = 8;
export const MAX_WHEEL_OPTION_LEN = 24;

const WHEEL_COLORS = Object.freeze([
  '#ff4f64', '#ffd23c', '#48d964', '#5ce1e6',
  '#9955ff', '#ff70b8', '#ff9a2e', '#3c8cff',
]);

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

function sanitizeOption(raw) {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u0000-\u001F\u007F<>]/g, '')
    .trim()
    .slice(0, MAX_WHEEL_OPTION_LEN);
}

export function sanitizeWheelOptions(rawOptions) {
  const list = Array.isArray(rawOptions)
    ? rawOptions.map(sanitizeOption).filter(Boolean).slice(0, MAX_WHEEL_OPTIONS)
    : [];
  if (list.length >= 2) return list;
  if (list.length === 1) return [list[0], 'Outra opção'];
  return [...DEFAULT_WHEEL_OPTIONS];
}

function hashSeed(seed, salt = 0) {
  let x = ((Math.trunc(Number(seed) || 1) ^ Math.imul(salt + 1, 0x9e3779b1)) | 0);
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return ((x ^ (x >>> 16)) >>> 0);
}

/**
 * PRNG determinístico a partir de `(mode, options, seed)`.
 * Retorna `{ resultIndex, label, count }`.
 */
export function pickRngResult(mode, options = [], seed = 1) {
  const cleanMode = typeof mode === 'string' && RNG_MODES.includes(mode.trim().toLowerCase())
    ? mode.trim().toLowerCase()
    : 'd6';
  const r = hashSeed(seed, 7);

  if (cleanMode === 'd6') {
    const resultIndex = r % 6;
    return { resultIndex, label: String(resultIndex + 1), count: 6 };
  }
  if (cleanMode === 'd20') {
    const resultIndex = r % 20;
    return { resultIndex, label: String(resultIndex + 1), count: 20 };
  }
  if (cleanMode === 'coin') {
    const resultIndex = r % 2;
    return { resultIndex, label: resultIndex === 0 ? 'CARA' : 'COROA', count: 2 };
  }
  const cleanOpts = sanitizeWheelOptions(options);
  const resultIndex = r % cleanOpts.length;
  return { resultIndex, label: cleanOpts[resultIndex], count: cleanOpts.length };
}

export function createRngWidget({
  mode = 'd6',
  options = [],
  seed,
  spinAt = Date.now(),
  spinMs = 2200,
} = {}) {
  const cleanMode = typeof mode === 'string' && RNG_MODES.includes(mode.trim().toLowerCase())
    ? mode.trim().toLowerCase()
    : 'd6';
  const cleanSeed = Number.isSafeInteger(seed)
    ? seed
    : (((Math.floor(Math.random() * 0x7ffffffe) + 1) ^ (Math.round(spinAt) & 0x7fffffff)) | 1);
  const cleanOpts = cleanMode === 'wheel' ? sanitizeWheelOptions(options) : [];
  const cleanSpinMs = clamp(Math.round(Number.isFinite(spinMs) ? spinMs : 2200), 1000, 4000);
  const cleanSpinAt = Number.isFinite(spinAt) && spinAt >= 0 ? Math.round(spinAt) : Date.now();
  const picked = pickRngResult(cleanMode, cleanOpts, cleanSeed);

  return Object.freeze({
    kind: 'rng',
    mode: cleanMode,
    options: Object.freeze(cleanOpts),
    seed: cleanSeed,
    spinAt: cleanSpinAt,
    spinMs: cleanSpinMs,
    resultIndex: picked.resultIndex,
  });
}

export function respinRngWidget(widget, nowMs = Date.now(), nextSeed) {
  const src = widget && typeof widget === 'object' ? widget : {};
  const mode = typeof src.mode === 'string' && RNG_MODES.includes(src.mode) ? src.mode : 'd6';
  const seed = Number.isSafeInteger(nextSeed)
    ? nextSeed
    : (((Math.floor(Math.random() * 0x7ffffffe) + 1) ^ (Math.round(nowMs) & 0x7fffffff) ^ ((src.seed || 0) * 31)) | 1);
  return createRngWidget({
    mode,
    options: src.options || [],
    seed,
    spinAt: nowMs,
    spinMs: src.spinMs || 2200,
  });
}

function labelForIndex(mode, options, idx) {
  if (mode === 'd6') return String((idx % 6) + 1);
  if (mode === 'd20') return String((idx % 20) + 1);
  if (mode === 'coin') return (idx % 2) === 0 ? 'CARA' : 'COROA';
  const cleanOpts = sanitizeWheelOptions(options);
  return cleanOpts[((idx % cleanOpts.length) + cleanOpts.length) % cleanOpts.length];
}

/**
 * Calcula deterministicamente o estado da animação do dado/moeda/roleta em `nowMs`.
 */
export function computeRngState(rawWidget, nowMs = Date.now()) {
  const w = rawWidget && typeof rawWidget === 'object' ? rawWidget : createRngWidget();
  const mode = RNG_MODES.includes(w.mode) ? w.mode : 'd6';
  const spinMs = clamp(Number.isFinite(w.spinMs) ? w.spinMs : 2200, 1000, 4000);
  const spinAt = Number.isFinite(w.spinAt) && w.spinAt >= 0 ? w.spinAt : 0;
  const elapsed = Math.max(0, nowMs - spinAt);
  const progress01 = clamp(elapsed / spinMs, 0, 1);
  const spinning = progress01 < 1;
  const landed = !spinning;
  const ease = 1 - Math.pow(1 - progress01, 3);

  const cleanOpts = mode === 'wheel' ? sanitizeWheelOptions(w.options) : [];
  const count = mode === 'd6' ? 6 : mode === 'd20' ? 20 : mode === 'coin' ? 2 : cleanOpts.length;
  const resultIndex = Number.isInteger(w.resultIndex) && w.resultIndex >= 0 && w.resultIndex < count
    ? w.resultIndex
    : pickRngResult(mode, cleanOpts, w.seed || 1).resultIndex;
  const finalLabel = labelForIndex(mode, cleanOpts, resultIndex);

  let angleRad = 0;
  let currentFace = finalLabel;

  if (mode === 'wheel') {
    const sliceA = (Math.PI * 2) / count;
    const rawTarget = -Math.PI / 2 - (resultIndex + 0.5) * sliceA;
    const targetMod = ((rawTarget % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    const totalSpin = 5 * Math.PI * 2 + targetMod;
    angleRad = ease * totalSpin;
    if (spinning) {
      // Qual fatia está sob o ponteiro em -PI/2 neste instante
      const rel = (((-Math.PI / 2 - angleRad) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
      const liveIdx = Math.floor(rel / sliceA) % count;
      currentFace = cleanOpts[liveIdx];
    }
  } else if (mode === 'coin') {
    const halfTurns = 8 + (resultIndex === 0 ? 0 : 1); // par -> CARA (0), ímpar -> COROA (PI)
    angleRad = ease * halfTurns * Math.PI;
    if (spinning) {
      const showingBack = Math.cos(angleRad) < 0;
      currentFace = showingBack ? 'COROA' : 'CARA';
    }
  } else {
    angleRad = spinning ? (1 - ease) * Math.PI * 6 : 0;
    if (spinning && progress01 < 0.92) {
      const step = Math.floor(ease * 22);
      const fakeIdx = hashSeed(w.seed || 1, step + 101) % count;
      currentFace = labelForIndex(mode, cleanOpts, fakeIdx);
    }
  }

  return {
    spinning,
    progress01,
    angleRad,
    currentFace,
    finalLabel,
    landed,
    resultIndex,
  };
}

function drawD6Pips(ctx, cx, cy, size, faceNum) {
  const n = clamp(Number(faceNum) || 1, 1, 6);
  const off = Math.round(size * 0.25);
  const pip = Math.max(4, Math.round(size * 0.14));
  const half = Math.floor(pip / 2);
  const coords = {
    1: [[0, 0]],
    2: [[-off, -off], [off, off]],
    3: [[-off, -off], [0, 0], [off, off]],
    4: [[-off, -off], [off, -off], [-off, off], [off, off]],
    5: [[-off, -off], [off, -off], [0, 0], [-off, off], [off, off]],
    6: [[-off, -off], [off, -off], [-off, 0], [off, 0], [-off, off], [off, off]],
  }[n];
  for (const [dx, dy] of coords) {
    ctx.fillStyle = n === 1 ? '#d92b3a' : '#1a1020';
    ctx.fillRect(Math.round(cx + dx - half), Math.round(cy + dy - half), pip, pip);
    ctx.fillStyle = n === 1 ? '#ff8ca0' : '#4a3d66';
    ctx.fillRect(Math.round(cx + dx - half), Math.round(cy + dy - half), Math.max(2, Math.floor(pip * 0.4)), Math.max(2, Math.floor(pip * 0.4)));
  }
}

function drawSparkles(ctx, cx, cy, r, nowMs, color) {
  const phase = Math.floor(nowMs / 180) % 2;
  ctx.fillStyle = color;
  const pts = [
    [-r, -r * 0.7], [r, -r * 0.8], [-r * 0.9, r * 0.75], [r * 0.85, r * 0.65],
  ];
  for (let i = 0; i < pts.length; i += 1) {
    const [dx, dy] = pts[i];
    const s = ((i + phase) % 2 === 0) ? 7 : 4;
    const x = Math.round(cx + dx);
    const y = Math.round(cy + dy);
    ctx.fillRect(x - s, y - 1, s * 2 + 1, 3);
    ctx.fillRect(x - 1, y - s, 3, s * 2 + 1);
  }
}

/**
 * Desenha o Dado D6 / D20, Moeda ou Roleta 16-bit em um canvas 2D.
 */
export function drawStageRngFrame(ctx, w, h, rawWidget, nowMs = Date.now()) {
  if (!ctx || !(w > 0 && h > 0)) return;
  const widget = rawWidget && typeof rawWidget === 'object' ? rawWidget : createRngWidget();
  const mode = RNG_MODES.includes(widget.mode) ? widget.mode : 'd6';
  const st = computeRngState(widget, nowMs);
  const minDim = Math.min(w, h);
  const border = Math.max(3, Math.round(minDim * 0.02));
  const shadow = Math.max(4, Math.round(minDim * 0.025));
  const blink = Math.floor(nowMs / 240) % 2 === 0;

  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, w, h);

  // Cartão base 16-bit
  const bw = w - shadow;
  const bh = h - shadow;
  ctx.fillStyle = '#070410';
  ctx.fillRect(shadow, shadow, bw, bh);
  ctx.fillStyle = '#1a1020';
  ctx.fillRect(0, 0, bw, bh);

  const accent = mode === 'd20' && st.landed && st.finalLabel === '20'
    ? (blink ? '#ffd23c' : '#fff7b0')
    : mode === 'd20' && st.landed && st.finalLabel === '1'
      ? (blink ? '#ff4f64' : '#ff9aa8')
      : mode === 'coin'
        ? '#ffd23c'
        : mode === 'wheel'
          ? '#5ce1e6'
          : '#ff70b8';

  ctx.fillStyle = '#0e142b';
  ctx.fillRect(border, border, bw - border * 2, bh - border * 2);
  const rim = Math.max(2, border - 1);
  ctx.fillStyle = accent;
  ctx.fillRect(border, border, bw - border * 2, rim);
  ctx.fillRect(border, bh - border - rim, bw - border * 2, rim);
  ctx.fillRect(border, border, rim, bh - border * 2);
  ctx.fillRect(bw - border - rim, border, rim, bh - border * 2);

  const cx = Math.round(bw / 2);
  const cy = Math.round(bh * 0.46);

  if (mode === 'd6') {
    const dieSize = Math.round(minDim * 0.48);
    const bounceY = st.spinning ? -Math.abs(Math.sin(st.progress01 * Math.PI * 5)) * minDim * 0.08 : 0;
    ctx.save();
    ctx.translate(cx, cy + bounceY);
    if (st.spinning) ctx.rotate(st.angleRad * 0.35);

    const half = Math.round(dieSize / 2);
    // Sombra + contorno + face creme 16-bit do dado
    ctx.fillStyle = '#070410';
    ctx.fillRect(-half + 6, -half + 6, dieSize, dieSize);
    ctx.fillStyle = '#1a1020';
    ctx.fillRect(-half - 4, -half - 4, dieSize + 8, dieSize + 8);
    ctx.fillStyle = '#fff5df';
    ctx.fillRect(-half, -half, dieSize, dieSize);
    // Chanfros do dado
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(-half, -half, dieSize, 6);
    ctx.fillRect(-half, -half, 6, dieSize);
    ctx.fillStyle = '#d9c5a0';
    ctx.fillRect(-half, half - 6, dieSize, 6);
    ctx.fillRect(half - 6, -half, 6, dieSize);

    drawD6Pips(ctx, 0, 0, dieSize, Number(st.currentFace));
    ctx.restore();

    if (st.landed) drawSparkles(ctx, cx, cy, dieSize * 0.68, nowMs, '#ffd23c');
  } else if (mode === 'd20') {
    const r = Math.round(minDim * 0.32);
    const isCrit = st.landed && st.finalLabel === '20';
    const isFail = st.landed && st.finalLabel === '1';

    ctx.save();
    ctx.translate(cx, cy);
    if (st.spinning) ctx.rotate(st.angleRad * 0.45);

    // Hexágono/icosaedro 16-bit facetado
    const poly = (rad, fill, stroke) => {
      ctx.beginPath();
      for (let i = 0; i < 6; i += 1) {
        const a = -Math.PI / 2 + (i * Math.PI) / 3;
        const px = Math.cos(a) * rad;
        const py = Math.sin(a) * rad;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      if (fill) { ctx.fillStyle = fill; ctx.fill(); }
      if (stroke) { ctx.lineWidth = 4; ctx.strokeStyle = stroke; ctx.stroke(); }
    };

    const fillOuter = isCrit ? '#ffd23c' : isFail ? '#c91f38' : '#3d2a7d';
    const fillInner = isCrit ? '#fff08a' : isFail ? '#ff4f64' : '#5e3ec2';
    poly(r + 5, '#1a1020');
    poly(r, fillOuter, '#1a1020');
    // Triângulo central estilo D20
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.72);
    ctx.lineTo(r * 0.64, r * 0.44);
    ctx.lineTo(-r * 0.64, r * 0.44);
    ctx.closePath();
    ctx.fillStyle = fillInner;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#1a1020';
    ctx.stroke();

    // Número D20
    const fontPx = Math.max(20, Math.round(r * 0.68));
    ctx.font = `bold ${fontPx}px "Consolas", "Courier New", monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#070410';
    ctx.fillText(st.currentFace, 2, 6);
    ctx.fillStyle = isCrit ? '#1a1020' : '#ffffff';
    ctx.fillText(st.currentFace, 0, 4);
    ctx.restore();

    if (isCrit) drawSparkles(ctx, cx, cy, r * 1.15, nowMs, '#ffd23c');
    else if (isFail) drawSparkles(ctx, cx, cy, r * 1.1, nowMs, '#ff4f64');
  } else if (mode === 'coin') {
    const r = Math.round(minDim * 0.28);
    const scaleX = Math.max(0.12, Math.abs(Math.cos(st.angleRad)));
    const bounceY = st.spinning ? -Math.sin(st.progress01 * Math.PI) * minDim * 0.14 : 0;
    const isCara = st.currentFace === 'CARA';

    ctx.save();
    ctx.translate(cx, cy + bounceY);
    ctx.scale(scaleX, 1);

    // Borda lateral da moeda
    ctx.beginPath();
    ctx.arc(4, 4, r + 3, 0, Math.PI * 2);
    ctx.fillStyle = '#1a1020';
    ctx.fill();

    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fillStyle = isCara ? '#ffd23c' : '#e0a224';
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#1a1020';
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(0, 0, r * 0.78, 0, Math.PI * 2);
    ctx.fillStyle = isCara ? '#fff08a' : '#f2bc38';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#9c6314';
    ctx.stroke();

    // Emblema 16-bit (Estrela para CARA, Coroa para COROA)
    ctx.font = `bold ${Math.max(24, Math.round(r * 0.85))}px "Consolas", "Courier New", monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#5c3409';
    ctx.fillText(isCara ? '★' : '♛', 0, 2);
    ctx.restore();

    if (st.landed) drawSparkles(ctx, cx, cy, r * 1.2, nowMs, '#fff08a');
  } else {
    // Roleta 16-bit (2..8 fatias coloridas + ponteiro no topo)
    const opts = sanitizeWheelOptions(widget.options);
    const n = opts.length;
    const sliceA = (Math.PI * 2) / n;
    const r = Math.round(minDim * 0.36);
    const wy = Math.round(bh * 0.45);

    // Anel escuro externo
    ctx.beginPath();
    ctx.arc(cx, wy, r + 5, 0, Math.PI * 2);
    ctx.fillStyle = '#1a1020';
    ctx.fill();

    for (let i = 0; i < n; i += 1) {
      const a0 = st.angleRad + i * sliceA;
      const a1 = a0 + sliceA;
      ctx.beginPath();
      ctx.moveTo(cx, wy);
      ctx.arc(cx, wy, r, a0, a1);
      ctx.closePath();
      ctx.fillStyle = WHEEL_COLORS[i % WHEEL_COLORS.length];
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#1a1020';
      ctx.stroke();

      // Texto da fatia
      const midA = (a0 + a1) / 2;
      ctx.save();
      ctx.translate(cx, wy);
      ctx.rotate(midA);
      const fontPx = Math.max(10, Math.min(16, Math.round(r * (n <= 4 ? 0.17 : 0.13))));
      ctx.font = `bold ${fontPx}px "Consolas", "Courier New", monospace`;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      const shortTxt = opts[i].length > 11 ? opts[i].slice(0, 10) + '…' : opts[i];
      ctx.fillStyle = '#070410';
      ctx.fillText(shortTxt, r - 9, 1, r * 0.68);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(shortTxt, r - 10, 0, r * 0.68);
      ctx.restore();
    }

    // Cubo central
    ctx.beginPath();
    ctx.arc(cx, wy, Math.max(10, Math.round(r * 0.16)), 0, Math.PI * 2);
    ctx.fillStyle = '#1a1020';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx, wy, Math.max(6, Math.round(r * 0.1)), 0, Math.PI * 2);
    ctx.fillStyle = '#ffd23c';
    ctx.fill();

    // Ponteiro triangular 16-bit no topo (12h)
    const pSize = Math.max(12, Math.round(r * 0.22));
    const py = wy - r - 3;
    ctx.beginPath();
    ctx.moveTo(cx, py + pSize);
    ctx.lineTo(cx - pSize * 0.65, py - 4);
    ctx.lineTo(cx + pSize * 0.65, py - 4);
    ctx.closePath();
    ctx.fillStyle = '#ffd23c';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#1a1020';
    ctx.stroke();
  }

  // Faixa inferior com resultado / status
  const barH = Math.max(28, Math.round(bh * 0.16));
  const barY = bh - border - rim - barH - 4;
  const barX = border + rim + 6;
  const barW = bw - (border + rim + 6) * 2;

  ctx.fillStyle = '#1a1020';
  ctx.fillRect(barX - 2, barY - 2, barW + 4, barH + 4);
  ctx.fillStyle = st.landed ? accent : '#1d2b57';
  ctx.fillRect(barX, barY, barW, barH);

  let bannerText = st.currentFace;
  if (mode === 'd6') bannerText = st.landed ? `D6 · TIROU ${st.finalLabel}!` : `D6 · ${st.currentFace}`;
  else if (mode === 'd20') {
    if (st.landed && st.finalLabel === '20') bannerText = '★ CRIT 20! ★';
    else if (st.landed && st.finalLabel === '1') bannerText = '✖ FAIL 1! ✖';
    else bannerText = st.landed ? `D20 · ${st.finalLabel}` : `D20 · ${st.currentFace}`;
  } else if (mode === 'coin') {
    bannerText = st.landed ? `MOEDA · ${st.finalLabel}!` : st.currentFace;
  } else if (mode === 'wheel') {
    bannerText = st.landed ? `★ ${st.finalLabel}` : `GIRANDO… ${st.currentFace}`;
  }

  const labelPx = Math.max(12, Math.min(20, Math.round(barH * 0.56)));
  ctx.font = `bold ${labelPx}px "Consolas", "Courier New", monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = st.landed ? '#1a1020' : '#fff4dc';
  ctx.fillText(bannerText, barX + barW / 2, barY + barH / 2 + 1, barW - 12);

  ctx.restore();
}

// --- Codificador PNG mínimo sem dependências para fallback Node headless ---
let crcTable;
function getCrcTable() {
  if (crcTable) return crcTable;
  crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    crcTable[n] = c >>> 0;
  }
  return crcTable;
}
function crc32(bytes) {
  const table = getCrcTable();
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) c = table[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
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
    zlib[pos] = off + len >= raw.length ? 1 : 0;
    zlib[pos + 1] = len & 0xff;
    zlib[pos + 2] = (len >>> 8) & 0xff;
    const nlen = (~len) & 0xffff;
    zlib[pos + 3] = nlen & 0xff;
    zlib[pos + 4] = (nlen >>> 8) & 0xff;
    zlib.set(raw.subarray(off, off + len), pos + 5);
    pos += 5 + len;
  }
  new DataView(zlib.buffer).setUint32(pos, adler32(raw), false);
  const sig = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = new Uint8Array(13);
  const ihdrView = new DataView(ihdr.buffer);
  ihdrView.setUint32(0, width, false);
  ihdrView.setUint32(4, height, false);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const parts = [sig, pngChunk('IHDR', ihdr), pngChunk('IDAT', zlib), pngChunk('IEND', new Uint8Array(0))];
  const out = new Uint8Array(parts.reduce((acc, p) => acc + p.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return new Blob([out], { type: 'image/png' });
}

function renderHeadlessRngPng(width, height) {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    const edge = y < 4 || y >= height - 4;
    for (let x = 0; x < width; x += 1) {
      const idx = (y * width + x) * 4;
      const isEdge = edge || x < 4 || x >= width - 4;
      rgba[idx] = isEdge ? 26 : 22;
      rgba[idx + 1] = isEdge ? 16 : 16;
      rgba[idx + 2] = isEdge ? 32 : 48;
      rgba[idx + 3] = 255;
    }
  }
  return encodeRgbaToPngBlob(width, height, rgba);
}

/**
 * Gera a miniatura PNG inicial do dado/roleta para colocação no palco.
 */
export async function renderRngThumbnailBlob(rawWidget) {
  const widget = createRngWidget(rawWidget);
  const width = 320;
  const height = 320;
  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      drawStageRngFrame(ctx, width, height, widget, widget.spinAt + widget.spinMs);
      let blob = null;
      if (typeof canvas.toBlob === 'function') {
        blob = await new Promise((resolve) => canvas.toBlob((b) => resolve(b || null), 'image/png'));
      }
      if (blob) return { blob, width, height, aspect: 1, widget };
    }
  }
  return { blob: renderHeadlessRngPng(width, height), width, height, aspect: 1, widget };
}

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

/**
 * Constrói a aba de Dado & Mini-Roleta 16-bit para o painel `🎲 Extras`.
 */
export function createStageDiceWheelPane({ onPlace = null, onNotice = null } = {}) {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') return null;

  const doc = document;
  const root = makeEl(doc, 'div', 'sdw-pane');
  root.setAttribute('role', 'region');
  root.setAttribute('aria-label', 'Dado e Mini-Roleta 16-bit');

  const state = {
    mode: 'd6',
    options: [...DEFAULT_WHEEL_OPTIONS],
    previewWidget: createRngWidget({ mode: 'd6', spinAt: Date.now() - 2500, spinMs: 1800 }),
  };

  // Prévia ao vivo 16-bit
  const previewWrap = makeEl(doc, 'div', 'sdw-preview-wrap');
  const previewCanvas = makeEl(doc, 'canvas', 'sdw-preview-canvas');
  previewCanvas.width = 240;
  previewCanvas.height = 240;
  previewCanvas.setAttribute('aria-label', 'Prévia do dado ou roleta');
  previewWrap.append(previewCanvas);

  // Modos
  const modeRow = makeEl(doc, 'div', 'sdw-modes');
  modeRow.setAttribute('role', 'group');
  modeRow.setAttribute('aria-label', 'Tipo de sorteio');
  const modeBtns = new Map();
  const modeDefs = [
    ['d6', '🎲 D6', 'Dado de 6 lados'],
    ['d20', '🔷 D20', 'Dado RPG de 20 lados'],
    ['coin', '🪙 Moeda', 'Cara ou Coroa'],
    ['wheel', '🎡 Roleta', 'Mini-roleta personalizada'],
  ];
  for (const [id, text, aria] of modeDefs) {
    const btn = makeBtn(doc, 'sdw-mode-btn', text, () => {
      state.mode = id;
      state.previewWidget = createRngWidget({ mode: id, options: state.options, spinAt: Date.now(), spinMs: 1600 });
      syncUi();
    }, aria);
    modeBtns.set(id, btn);
    modeRow.append(btn);
  }

  // Editor de opções da Roleta (2..8)
  const wheelBox = makeEl(doc, 'div', 'sdw-wheel-box');
  const presetsBar = makeEl(doc, 'div', 'sdw-wheel-presets');
  const presetDefs = [
    ['🎮 Jogos', ['Co-op', 'Terror', 'Corrida', 'Luta']],
    ['✅ Sim / Não', ['SIM!', 'NÃO!', 'TALVEZ', 'GIRA DE NOVO']],
    ['🍿 Sessão', ['Filme', 'Série', 'Anime', 'Jogar']],
  ];
  for (const [labelText, opts] of presetDefs) {
    presetsBar.append(makeBtn(doc, 'sdw-preset-chip', labelText, () => {
      state.options = [...opts];
      state.previewWidget = createRngWidget({ mode: 'wheel', options: state.options, spinAt: Date.now(), spinMs: 1600 });
      renderOptions();
    }, `Usar lista ${labelText}`));
  }

  const optList = makeEl(doc, 'div', 'sdw-opt-list');
  const addOptBtn = makeBtn(doc, 'sdw-add-opt', '+ Adicionar opção (máx. 8)', () => {
    if (state.options.length >= MAX_WHEEL_OPTIONS) return;
    state.options.push(`Opção ${state.options.length + 1}`);
    renderOptions();
  }, 'Adicionar nova fatia na roleta');

  wheelBox.append(presetsBar, optList, addOptBtn);

  function renderOptions() {
    optList.replaceChildren();
    state.options.forEach((opt, idx) => {
      const row = makeEl(doc, 'div', 'sdw-opt-row');
      const swatch = makeEl(doc, 'span', 'sdw-opt-swatch');
      swatch.style.background = WHEEL_COLORS[idx % WHEEL_COLORS.length];
      const inp = makeEl(doc, 'input', 'sdw-opt-input');
      inp.type = 'text';
      inp.maxLength = MAX_WHEEL_OPTION_LEN;
      inp.value = opt;
      inp.placeholder = `Opção ${idx + 1}`;
      inp.setAttribute('aria-label', `Opção ${idx + 1} da roleta`);
      inp.addEventListener('input', () => {
        state.options[idx] = sanitizeOption(inp.value);
        state.previewWidget = createRngWidget({
          mode: 'wheel',
          options: state.options,
          seed: state.previewWidget.seed,
          spinAt: state.previewWidget.spinAt - 3000,
          spinMs: 1600,
        });
      });
      const del = makeBtn(doc, 'sdw-opt-del', '×', () => {
        if (state.options.length <= 2) return;
        state.options.splice(idx, 1);
        renderOptions();
      }, `Remover opção ${idx + 1}`);
      del.disabled = state.options.length <= 2;
      row.append(swatch, inp, del);
      optList.append(row);
    });
    addOptBtn.disabled = state.options.length >= MAX_WHEEL_OPTIONS;
  }

  // Botões de ação
  let busy = false;
  const actions = makeEl(doc, 'div', 'sdw-actions');
  const testBtn = makeBtn(doc, 'sdw-btn-secondary', '↻ Testar', () => {
    state.previewWidget = createRngWidget({
      mode: state.mode,
      options: state.options,
      spinAt: Date.now(),
      spinMs: 1600,
    });
  }, 'Testar giro na prévia');

  const placeBtn = makeBtn(doc, 'sdw-btn-primary', '🎲 Jogar & Girar no Palco', async () => {
    if (busy || typeof onPlace !== 'function') return;
    const cleanOpts = state.mode === 'wheel' ? state.options.map(sanitizeOption).filter(Boolean) : [];
    if (state.mode === 'wheel' && cleanOpts.length < 2) {
      onNotice?.('Preencha pelo menos 2 opções para girar a roleta.');
      return;
    }
    busy = true;
    placeBtn.disabled = true;
    try {
      const widget = createRngWidget({
        mode: state.mode,
        options: cleanOpts,
        spinAt: Date.now(),
        spinMs: state.mode === 'wheel' ? 2800 : 2000,
      });
      const rendered = await renderRngThumbnailBlob(widget);
      const titles = { d6: 'Dado D6', d20: 'Dado D20', coin: 'Cara ou Coroa', wheel: 'Mini-Roleta' };
      await onPlace({ ...rendered, title: titles[widget.mode] || 'Dado & Roleta', ttlMs: 0 });
    } catch {
      onNotice?.('Não foi possível criar o sorteio 16-bit.');
    } finally {
      busy = false;
      placeBtn.disabled = false;
    }
  }, 'Colocar no palco e girar para toda a sala');

  actions.append(testBtn, placeBtn);
  root.append(previewWrap, modeRow, wheelBox, actions);

  function syncUi() {
    for (const [id, btn] of modeBtns) btn.setAttribute('aria-pressed', String(state.mode === id));
    wheelBox.hidden = state.mode !== 'wheel';
    if (state.mode === 'wheel') renderOptions();
  }

  const pCtx = previewCanvas.getContext('2d');
  let rafId = null;
  function tick() {
    rafId = null;
    if (!root.isConnected) return;
    if (pCtx) drawStageRngFrame(pCtx, previewCanvas.width, previewCanvas.height, state.previewWidget, Date.now());
    rafId = requestAnimationFrame(tick);
  }
  const startTimer = setInterval(() => {
    if (root.isConnected && !rafId) tick();
  }, 150);

  syncUi();
  if (pCtx) drawStageRngFrame(pCtx, previewCanvas.width, previewCanvas.height, state.previewWidget, Date.now());

  root.destroy = () => {
    clearInterval(startTimer);
    if (rafId) cancelAnimationFrame(rafId);
    rafId = null;
  };

  return root;
}
