// Criador de Figurinhas 16-bit (KamiHub v1.7.0)
// Motor puro de pixelização com recorte (quadrado/círculo/inteiro), remoção de fundo
// por flood-fill nos 4 cantos, quantização em 5 paletas 16-bit, contorno pixelado
// e exportação PNG 256×256 nearest-neighbor (funciona no Browser e em Node --test).

export const STICKER_OUTPUT_SIZE = 256;
export const STICKER_GRID_SIZES = Object.freeze([48, 64, 96]);
export const STICKER_CROPS = Object.freeze(['square', 'circle', 'full']);
export const STICKER_OUTLINES = Object.freeze(['black', 'white', 'gold', 'none']);

export const STICKER_PALETTES = Object.freeze({
  vivid: Object.freeze({
    id: 'vivid',
    label: '16-Bit Vivo',
    colors: Object.freeze([
      [16, 12, 28], [45, 34, 64], [92, 82, 118], [156, 152, 178], [218, 220, 234], [255, 252, 245],
      [98, 18, 38], [186, 32, 56], [255, 79, 100], [255, 148, 140],
      [120, 56, 26], [198, 104, 42], [255, 154, 46], [255, 210, 60], [255, 242, 148],
      [255, 206, 170], [228, 158, 122], [176, 108, 78],
      [18, 76, 54], [42, 152, 78], [72, 217, 100], [168, 245, 132],
      [18, 78, 116], [40, 144, 204], [92, 225, 230], [178, 246, 255],
      [34, 52, 138], [60, 140, 255], [116, 70, 212], [172, 116, 255], [255, 112, 184], [255, 182, 224],
    ]),
  }),
  natal: Object.freeze({
    id: 'natal',
    label: 'Natal',
    colors: Object.freeze([
      [20, 14, 36], [13, 21, 48], [32, 52, 104], [74, 108, 176], [128, 206, 255], [255, 248, 234],
      [255, 224, 178], [255, 210, 60], [238, 146, 36], [132, 68, 36], [92, 51, 34],
      [143, 19, 35], [217, 43, 58], [255, 107, 139],
      [21, 76, 56], [47, 168, 90], [142, 240, 176], [198, 236, 245],
    ]),
  }),
  cyber: Object.freeze({
    id: 'cyber',
    label: 'Cyber Neon',
    colors: Object.freeze([
      [9, 6, 26], [27, 16, 66], [56, 26, 128], [109, 30, 245], [184, 77, 255],
      [146, 18, 98], [255, 47, 168], [255, 136, 209],
      [13, 77, 99], [0, 176, 214], [0, 240, 255], [184, 255, 255],
      [28, 140, 108], [61, 255, 158], [255, 230, 77], [247, 251, 255],
    ]),
  }),
  gameboy: Object.freeze({
    id: 'gameboy',
    label: 'Game Boy',
    colors: Object.freeze([
      [15, 56, 15],
      [48, 98, 48],
      [139, 172, 15],
      [155, 188, 15],
    ]),
  }),
  terror: Object.freeze({
    id: 'terror',
    label: 'Terror',
    colors: Object.freeze([
      [9, 4, 8], [28, 11, 18], [59, 37, 46], [104, 82, 92], [164, 144, 148],
      [230, 216, 204], [255, 242, 232],
      [94, 10, 20], [179, 18, 31], [255, 46, 67], [255, 120, 120],
      [79, 89, 50], [140, 118, 62], [217, 138, 43],
    ]),
  }),
});

const OUTLINE_RGB = Object.freeze({
  black: Object.freeze([20, 14, 32]),
  white: Object.freeze([255, 252, 244]),
  gold: Object.freeze([255, 210, 60]),
});

const BAYER_2X2 = Object.freeze([
  Object.freeze([-0.5, 0.5]),
  Object.freeze([0.25, -0.25]),
]);

/**
 * Sanitiza opções de pixelização de figurinhas 16-bit.
 */
export function sanitizeStickerOptions(options) {
  const src = options && typeof options === 'object' ? options : {};
  const rawGrid = Number(src.gridSize);
  const gridSize = STICKER_GRID_SIZES.includes(rawGrid) ? rawGrid : 64;
  const rawCrop = typeof src.crop === 'string' ? src.crop.trim().toLowerCase() : 'square';
  const crop = STICKER_CROPS.includes(rawCrop) ? rawCrop : 'square';
  const removeBg = Boolean(src.removeBg);
  const rawTol = Number(src.bgTolerance);
  const bgTolerance = Number.isFinite(rawTol) ? Math.max(0, Math.min(80, Math.round(rawTol))) : 28;
  const rawPal = typeof src.palette === 'string' ? src.palette.trim().toLowerCase() : 'vivid';
  const palette = Object.hasOwn(STICKER_PALETTES, rawPal) ? rawPal : 'vivid';
  const rawOutline = typeof src.outline === 'string' ? src.outline.trim().toLowerCase() : 'black';
  const outline = STICKER_OUTLINES.includes(rawOutline) ? rawOutline : 'black';
  return { gridSize, crop, removeBg, bgTolerance, palette, outline };
}

function nearestPaletteColor(r, g, b, colors) {
  let best = colors[0];
  let bestDist = Infinity;
  for (let i = 0; i < colors.length; i += 1) {
    const c = colors[i];
    const dr = r - c[0];
    const dg = g - c[1];
    const db = b - c[2];
    const dist = 2 * dr * dr + 4 * dg * dg + 3 * db * db;
    if (dist < bestDist) {
      bestDist = dist;
      best = c;
    }
  }
  return best;
}

function clampByte(v) {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

function removeCornerBackground(grid, g, x0, y0, x1, y1, tolerance) {
  if (x1 < x0 || y1 < y0) return;
  const maxDist = tolerance * 2.2;
  const maxDistSq = maxDist * maxDist;
  const corners = [
    [x0, y0],
    [x1, y0],
    [x0, y1],
    [x1, y1],
  ];
  const visited = new Uint8Array(g * g);
  const queueX = new Int32Array(g * g);
  const queueY = new Int32Array(g * g);

  for (const [cx, cy] of corners) {
    const startPos = cy * g + cx;
    if (visited[startPos]) continue;
    const sIdx = startPos * 4;
    if (grid[sIdx + 3] < 16) continue;

    const sr = grid[sIdx];
    const sg = grid[sIdx + 1];
    const sb = grid[sIdx + 2];

    let head = 0;
    let tail = 0;
    visited[startPos] = 1;
    queueX[tail] = cx;
    queueY[tail] = cy;
    tail += 1;

    while (head < tail) {
      const x = queueX[head];
      const y = queueY[head];
      head += 1;

      const idx = (y * g + x) * 4;
      grid[idx] = 0;
      grid[idx + 1] = 0;
      grid[idx + 2] = 0;
      grid[idx + 3] = 0;

      const neighbors = [
        [x - 1, y],
        [x + 1, y],
        [x, y - 1],
        [x, y + 1],
      ];
      for (let k = 0; k < 4; k += 1) {
        const nx = neighbors[k][0];
        const ny = neighbors[k][1];
        if (nx < x0 || nx > x1 || ny < y0 || ny > y1) continue;
        const nPos = ny * g + nx;
        if (visited[nPos]) continue;
        const nIdx = nPos * 4;
        if (grid[nIdx + 3] < 16) {
          visited[nPos] = 1;
          continue;
        }
        const dr = grid[nIdx] - sr;
        const dg = grid[nIdx + 1] - sg;
        const db = grid[nIdx + 2] - sb;
        if (dr * dr + dg * dg + db * db <= maxDistSq) {
          visited[nPos] = 1;
          queueX[tail] = nx;
          queueY[tail] = ny;
          tail += 1;
        }
      }
    }
  }
}

/**
 * Motor puro de pixelização sobre buffer RGBA (funciona em Browser e Node sem DOM).
 * Retorna `{ gridSize, gridData, outputSize: 256, outputData, options }`.
 */
export function pixelizeImageData(rgbaData, srcW, srcH, rawOptions = {}) {
  const w = Math.floor(Number(srcW));
  const h = Math.floor(Number(srcH));
  if (!rgbaData || !Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0 || rgbaData.length < w * h * 4) {
    throw new Error('Dados RGBA inválidos para pixelização da figurinha.');
  }

  const opts = sanitizeStickerOptions(rawOptions);
  const g = opts.gridSize;
  const pad = opts.outline === 'none' ? 0 : 1;
  const inner = g - pad * 2;
  const grid = new Uint8ClampedArray(g * g * 4);

  let sx0 = 0;
  let sy0 = 0;
  let sw = w;
  let sh = h;
  let dx0 = pad;
  let dy0 = pad;
  let dw = inner;
  let dh = inner;

  if (opts.crop === 'square' || opts.crop === 'circle') {
    const side = Math.min(w, h);
    sx0 = (w - side) / 2;
    sy0 = (h - side) / 2;
    sw = side;
    sh = side;
  } else {
    const scale = Math.min(inner / w, inner / h);
    dw = Math.max(1, Math.round(w * scale));
    dh = Math.max(1, Math.round(h * scale));
    dx0 = pad + Math.floor((inner - dw) / 2);
    dy0 = pad + Math.floor((inner - dh) / 2);
  }

  // 1. Reamostragem para a grade 48 / 64 / 96 (média em caixa ao reduzir, nearest ao ampliar)
  const downsampling = sw > dw || sh > dh;
  for (let gy = 0; gy < dh; gy += 1) {
    const fy0 = sy0 + (gy * sh) / dh;
    const fy1 = sy0 + ((gy + 1) * sh) / dh;
    const iy0 = Math.max(0, Math.min(h - 1, Math.floor(fy0)));
    const iy1 = Math.max(iy0 + 1, Math.min(h, Math.ceil(fy1)));
    const nearestY = Math.max(0, Math.min(h - 1, Math.floor(sy0 + ((gy + 0.5) * sh) / dh)));

    for (let gx = 0; gx < dw; gx += 1) {
      const dstIdx = ((dy0 + gy) * g + (dx0 + gx)) * 4;
      if (!downsampling) {
        const nearestX = Math.max(0, Math.min(w - 1, Math.floor(sx0 + ((gx + 0.5) * sw) / dw)));
        const sIdx = (nearestY * w + nearestX) * 4;
        grid[dstIdx] = rgbaData[sIdx];
        grid[dstIdx + 1] = rgbaData[sIdx + 1];
        grid[dstIdx + 2] = rgbaData[sIdx + 2];
        grid[dstIdx + 3] = rgbaData[sIdx + 3];
        continue;
      }

      const fx0 = sx0 + (gx * sw) / dw;
      const fx1 = sx0 + ((gx + 1) * sw) / dw;
      const ix0 = Math.max(0, Math.min(w - 1, Math.floor(fx0)));
      const ix1 = Math.max(ix0 + 1, Math.min(w, Math.ceil(fx1)));

      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let sumA = 0;
      let weightA = 0;
      let count = 0;

      for (let sy = iy0; sy < iy1; sy += 1) {
        const rowOff = sy * w;
        for (let sx = ix0; sx < ix1; sx += 1) {
          const sIdx = (rowOff + sx) * 4;
          const a = rgbaData[sIdx + 3];
          sumA += a;
          if (a > 0) {
            sumR += rgbaData[sIdx] * a;
            sumG += rgbaData[sIdx + 1] * a;
            sumB += rgbaData[sIdx + 2] * a;
            weightA += a;
          }
          count += 1;
        }
      }

      const avgA = count > 0 ? Math.round(sumA / count) : 0;
      if (avgA > 0 && weightA > 0) {
        grid[dstIdx] = Math.round(sumR / weightA);
        grid[dstIdx + 1] = Math.round(sumG / weightA);
        grid[dstIdx + 2] = Math.round(sumB / weightA);
        grid[dstIdx + 3] = avgA;
      }
    }
  }

  // 2. Remoção de fundo por flood-fill a partir dos 4 cantos do conteúdo
  if (opts.removeBg) {
    removeCornerBackground(grid, g, dx0, dy0, dx0 + dw - 1, dy0 + dh - 1, opts.bgTolerance);
  }

  // 3. Máscara circular opcional
  if (opts.crop === 'circle') {
    const cx = (g - 1) / 2;
    const cy = (g - 1) / 2;
    const radius = inner / 2 - 0.25;
    const rSq = radius * radius;
    for (let y = 0; y < g; y += 1) {
      const dy = y - cy;
      for (let x = 0; x < g; x += 1) {
        const dx = x - cx;
        if (dx * dx + dy * dy > rSq) {
          const idx = (y * g + x) * 4;
          grid[idx] = 0;
          grid[idx + 1] = 0;
          grid[idx + 2] = 0;
          grid[idx + 3] = 0;
        }
      }
    }
  }

  // 4. Quantização de paleta 16-bit + dither Bayer 2×2 suave + recorte de alfa rígido
  const paletteColors = STICKER_PALETTES[opts.palette].colors;
  const ditherAmp = opts.palette === 'gameboy' ? 28 : 10;
  for (let y = 0; y < g; y += 1) {
    const bRow = BAYER_2X2[y & 1];
    for (let x = 0; x < g; x += 1) {
      const idx = (y * g + x) * 4;
      if (grid[idx + 3] < 128) {
        grid[idx] = 0;
        grid[idx + 1] = 0;
        grid[idx + 2] = 0;
        grid[idx + 3] = 0;
        continue;
      }
      const d = bRow[x & 1] * ditherAmp;
      const picked = nearestPaletteColor(
        clampByte(grid[idx] + d),
        clampByte(grid[idx + 1] + d),
        clampByte(grid[idx + 2] + d),
        paletteColors,
      );
      grid[idx] = picked[0];
      grid[idx + 1] = picked[1];
      grid[idx + 2] = picked[2];
      grid[idx + 3] = 255;
    }
  }

  // 5. Contorno pixel-art 1px (4-conectado) sem cortar bordas
  if (opts.outline !== 'none') {
    const outCol = OUTLINE_RGB[opts.outline];
    const mask = new Uint8Array(g * g);
    for (let i = 0; i < g * g; i += 1) {
      if (grid[i * 4 + 3] >= 128) mask[i] = 1;
    }
    for (let y = 0; y < g; y += 1) {
      for (let x = 0; x < g; x += 1) {
        const pos = y * g + x;
        if (mask[pos]) continue;
        const touch =
          (x > 0 && mask[pos - 1]) ||
          (x + 1 < g && mask[pos + 1]) ||
          (y > 0 && mask[pos - g]) ||
          (y + 1 < g && mask[pos + g]);
        if (touch) {
          const idx = pos * 4;
          grid[idx] = outCol[0];
          grid[idx + 1] = outCol[1];
          grid[idx + 2] = outCol[2];
          grid[idx + 3] = 255;
        }
      }
    }
  }

  // 6. Escala nearest-neighbor exata para 256×256
  const outSize = STICKER_OUTPUT_SIZE;
  const outputData = new Uint8ClampedArray(outSize * outSize * 4);
  for (let oy = 0; oy < outSize; oy += 1) {
    const sy = Math.floor((oy * g) / outSize);
    const srcRow = sy * g;
    const dstRow = oy * outSize;
    for (let ox = 0; ox < outSize; ox += 1) {
      const sx = Math.floor((ox * g) / outSize);
      const sIdx = (srcRow + sx) * 4;
      const dIdx = (dstRow + ox) * 4;
      outputData[dIdx] = grid[sIdx];
      outputData[dIdx + 1] = grid[sIdx + 1];
      outputData[dIdx + 2] = grid[sIdx + 2];
      outputData[dIdx + 3] = grid[sIdx + 3];
    }
  }

  return {
    gridSize: g,
    gridData: grid,
    outputSize: outSize,
    outputData,
    options: opts,
  };
}

// --- Codificador PNG RGBA mínimo sem dependências (fallback para Node --test sem DOM) ---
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

function extractSourceImageData(source) {
  if (!source || typeof source !== 'object') {
    throw new Error('Imagem de origem inválida para figurinha.');
  }

  // ImageData ou mock Node `{ width, height, data }`
  if (source.data && typeof source.data.length === 'number' && Number(source.width) > 0 && Number(source.height) > 0) {
    return {
      width: Math.floor(Number(source.width)),
      height: Math.floor(Number(source.height)),
      data: source.data,
    };
  }

  // Canvas ou mock com getContext('2d').getImageData(...)
  if (typeof source.getContext === 'function' && Number(source.width) > 0 && Number(source.height) > 0) {
    const ctx = source.getContext('2d');
    if (ctx && typeof ctx.getImageData === 'function') {
      const imgData = ctx.getImageData(0, 0, Math.floor(source.width), Math.floor(source.height));
      if (imgData?.data) {
        return { width: imgData.width, height: imgData.height, data: imgData.data };
      }
    }
  }

  // HTMLImageElement, ImageBitmap ou HTMLVideoElement no navegador
  const rawW = Number(source.naturalWidth || source.videoWidth || source.width || 0);
  const rawH = Number(source.naturalHeight || source.videoHeight || source.height || 0);
  if (rawW > 0 && rawH > 0 && typeof document !== 'undefined' && typeof document.createElement === 'function') {
    const maxDim = 1024;
    const scale = Math.min(1, maxDim / Math.max(rawW, rawH));
    const tw = Math.max(1, Math.round(rawW * scale));
    const th = Math.max(1, Math.round(rawH * scale));
    const tmp = document.createElement('canvas');
    tmp.width = tw;
    tmp.height = th;
    const ctx = tmp.getContext('2d');
    ctx.drawImage(source, 0, 0, tw, th);
    const imgData = ctx.getImageData(0, 0, tw, th);
    return { width: tw, height: th, data: imgData.data };
  }

  throw new Error('Não foi possível ler os pixels da imagem de origem.');
}

/**
 * Converte `<canvas>`, `ImageBitmap`, `HTMLImageElement` ou `ImageData` mock em figurinha 16-bit 256×256 PNG `Blob`.
 */
export async function pixelizeImageToSticker(sourceCanvasOrBitmap, options = {}) {
  const src = extractSourceImageData(sourceCanvasOrBitmap);
  const result = pixelizeImageData(src.data, src.width, src.height, options);
  const size = result.outputSize;

  let blob = null;
  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    const outCanvas = document.createElement('canvas');
    outCanvas.width = size;
    outCanvas.height = size;
    const ctx = outCanvas.getContext('2d');
    if (ctx && typeof ctx.createImageData === 'function' && typeof ctx.putImageData === 'function') {
      ctx.imageSmoothingEnabled = false;
      const imgData = ctx.createImageData(size, size);
      imgData.data.set(result.outputData);
      ctx.putImageData(imgData, 0, 0);
      if (typeof outCanvas.toBlob === 'function') {
        blob = await new Promise((resolve) => {
          outCanvas.toBlob((b) => resolve(b || null), 'image/png');
        });
      }
    }
  }

  if (!blob) {
    blob = encodeRgbaToPngBlob(size, size, result.outputData);
  }

  return {
    blob,
    width: size,
    height: size,
    aspect: 1,
    gridSize: result.gridSize,
    options: result.options,
    outputData: result.outputData,
  };
}

// --- Interface DOM imperativa segura para embutir em stage-media-tray ---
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

function loadBlobToSourceCanvas(blob) {
  return new Promise((resolve, reject) => {
    if (!(blob instanceof Blob) || !blob.type.startsWith('image/')) {
      reject(new Error('Envie um arquivo de imagem PNG, JPG, WebP ou GIF.'));
      return;
    }
    const url = URL.createObjectURL(blob);
    const img = document.createElement('img');
    img.onload = () => {
      try {
        const w = img.naturalWidth || img.width;
        const h = img.naturalHeight || img.height;
        if (!w || !h) throw new Error('Imagem vazia.');
        const maxDim = 1024;
        const scale = Math.min(1, maxDim / Math.max(w, h));
        const cw = Math.max(1, Math.round(w * scale));
        const ch = Math.max(1, Math.round(h * scale));
        const c = document.createElement('canvas');
        c.width = cw;
        c.height = ch;
        const ctx = c.getContext('2d');
        ctx.drawImage(img, 0, 0, cw, ch);
        const imgData = ctx.getImageData(0, 0, cw, ch);
        resolve({ width: cw, height: ch, data: imgData.data });
      } catch (err) {
        reject(err);
      } finally {
        URL.revokeObjectURL(url);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Não foi possível abrir esta imagem.'));
    };
    img.src = url;
  });
}

export function createStickerCreatorPane({
  onPlace = null,
  onSave = null,
  onNotice = null,
} = {}) {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
    return null;
  }

  const doc = document;
  const state = sanitizeStickerOptions({
    gridSize: 64,
    crop: 'square',
    removeBg: false,
    bgTolerance: 28,
    palette: 'vivid',
    outline: 'black',
  });

  let sourceImageData = null;
  let sourceTitle = '';
  let lastRendered = null;
  let renderTimer = null;
  let busy = false;

  const root = makeEl(doc, 'div', 'stc-pane');
  root.setAttribute('role', 'region');
  root.setAttribute('aria-label', 'Criador de Figurinhas 16-bit');

  // Barra de origem (Escolher foto + Colar)
  const srcBar = makeEl(doc, 'div', 'stc-source-bar');
  const fileInput = makeEl(doc, 'input', '');
  fileInput.type = 'file';
  fileInput.hidden = true;
  fileInput.accept = 'image/png,image/jpeg,image/webp,image/gif';

  const pickBtn = makeBtn(doc, 'stc-btn stc-src-btn', 'Escolher Foto', () => fileInput.click(), 'Escolher foto do aparelho');
  const pasteBtn = makeBtn(doc, 'stc-btn stc-src-btn', 'Colar Print', handlePasteButton, 'Colar imagem da área de transferência');
  srcBar.append(pickBtn, pasteBtn, fileInput);

  // Prévia ao vivo 256×256 sobre fundo xadrez de transparência
  const previewWrap = makeEl(doc, 'div', 'stc-preview-wrap');
  const previewCanvas = makeEl(doc, 'canvas', 'stc-preview-canvas');
  previewCanvas.width = STICKER_OUTPUT_SIZE;
  previewCanvas.height = STICKER_OUTPUT_SIZE;
  previewCanvas.setAttribute('aria-label', 'Prévia da figurinha 16-bit');
  const emptyHint = makeEl(doc, 'div', 'stc-empty-hint');
  emptyHint.append(
    makeEl(doc, 'strong', '', 'Transforme qualquer foto em figurinha 16-bit'),
    makeEl(doc, 'span', '', 'Escolha uma foto, arraste aqui ou aperte Ctrl+V'),
  );
  previewWrap.append(previewCanvas, emptyHint);

  // Recorte + Grade
  function buildGroup(labelText, items, getActive, onSelect, compact = false) {
    const row = makeEl(doc, 'div', compact ? 'stc-row stc-row-compact' : 'stc-row');
    row.setAttribute('role', 'group');
    row.setAttribute('aria-label', labelText);
    row.append(makeEl(doc, 'span', 'stc-label', labelText));
    const btns = makeEl(doc, 'div', 'stc-btn-group');
    const map = new Map();
    for (const item of items) {
      const btn = makeBtn(doc, 'stc-opt-btn', item.text, () => {
        onSelect(item.id);
        syncUi();
        schedulePreview();
      }, item.title || item.text);
      if (item.swatches) {
        const dots = makeEl(doc, 'span', 'stc-pal-dots');
        for (const rgb of item.swatches) {
          const dot = makeEl(doc, 'i', '');
          dot.style.background = `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`;
          dots.append(dot);
        }
        btn.prepend(dots);
      }
      map.set(item.id, btn);
      btns.append(btn);
    }
    row.append(btns);
    return { row, map, getActive };
  }

  const cropGroup = buildGroup(
    'Recorte',
    [
      { id: 'square', text: 'Quadrado' },
      { id: 'circle', text: 'Círculo' },
      { id: 'full', text: 'Inteiro' },
    ],
    () => state.crop,
    (id) => { state.crop = id; },
  );

  const gridGroup = buildGroup(
    'Grade',
    [
      { id: 48, text: '48px' },
      { id: 64, text: '64px' },
      { id: 96, text: '96px' },
    ],
    () => state.gridSize,
    (id) => { state.gridSize = id; },
  );

  const outlineGroup = buildGroup(
    'Contorno',
    [
      { id: 'black', text: 'Preto' },
      { id: 'white', text: 'Branco' },
      { id: 'gold', text: 'Ouro' },
      { id: 'none', text: 'Nenhum' },
    ],
    () => state.outline,
    (id) => { state.outline = id; },
  );

  // Remover Fundo + Slider Tolerância (0..80)
  const bgRow = makeEl(doc, 'div', 'stc-row stc-bg-row');
  const bgToggle = makeBtn(doc, 'stc-opt-btn stc-bg-toggle', 'Remover Fundo', () => {
    state.removeBg = !state.removeBg;
    syncUi();
    schedulePreview();
  }, 'Remover fundo a partir dos 4 cantos');
  const tolWrap = makeEl(doc, 'label', 'stc-tol-wrap');
  const tolSlider = makeEl(doc, 'input', 'stc-tol-slider');
  tolSlider.type = 'range';
  tolSlider.min = '0';
  tolSlider.max = '80';
  tolSlider.step = '1';
  tolSlider.value = String(state.bgTolerance);
  tolSlider.setAttribute('aria-label', 'Tolerância de remoção de fundo');
  const tolValue = makeEl(doc, 'span', 'stc-tol-val', `Tol ${state.bgTolerance}`);
  tolWrap.append(tolSlider, tolValue);
  bgRow.append(bgToggle, tolWrap);

  // Paletas (5)
  const palItems = Object.values(STICKER_PALETTES).map((p) => {
    const step = Math.max(1, Math.floor(p.colors.length / 4));
    return {
      id: p.id,
      text: p.label,
      swatches: [p.colors[0], p.colors[Math.min(step, p.colors.length - 1)], p.colors[Math.min(step * 2, p.colors.length - 1)], p.colors[p.colors.length - 1]],
    };
  });
  const paletteGroup = buildGroup(
    'Paleta',
    palItems,
    () => state.palette,
    (id) => { state.palette = id; },
  );
  paletteGroup.row.classList.add('stc-pal-row');

  // Nome opcional da figurinha
  const nameInput = makeEl(doc, 'input', 'stc-name-input');
  nameInput.type = 'text';
  nameInput.maxLength = 40;
  nameInput.placeholder = 'Nome da figurinha (opcional)...';
  nameInput.setAttribute('aria-label', 'Nome da figurinha');

  // Ações finais
  const actions = makeEl(doc, 'div', 'stc-actions');
  const placeBtn = makeBtn(
    doc,
    'stc-btn stc-btn-primary',
    '▶ Jogar na Tela',
    () => exportAndDispatch(onPlace),
    'Jogar figurinha 16-bit na tela',
  );
  const saveBtn = makeBtn(
    doc,
    'stc-btn stc-btn-secondary',
    '★ Salvar em Minhas',
    () => exportAndDispatch(onSave),
    'Salvar figurinha em Minhas',
  );
  actions.append(placeBtn);
  if (typeof onSave === 'function') actions.append(saveBtn);

  root.append(
    srcBar,
    previewWrap,
    cropGroup.row,
    bgRow,
    gridGroup.row,
    paletteGroup.row,
    outlineGroup.row,
    nameInput,
    actions,
  );

  function cleanStickerName() {
    const raw = (nameInput.value || sourceTitle || 'Figurinha 16-bit')
      .replace(/\.[^.]+$/, '')
      .replace(/[\u0000-\u001F\u007F<>]/g, '')
      .trim()
      .slice(0, 40);
    return raw || 'Figurinha 16-bit';
  }

  function syncUi() {
    for (const grp of [cropGroup, gridGroup, outlineGroup, paletteGroup]) {
      const active = grp.getActive();
      for (const [id, btn] of grp.map) {
        btn.setAttribute('aria-pressed', String(id === active));
      }
    }
    bgToggle.setAttribute('aria-pressed', String(state.removeBg));
    tolSlider.disabled = !state.removeBg;
    tolValue.textContent = `Tol ${state.bgTolerance}`;
    const hasSrc = Boolean(sourceImageData);
    emptyHint.hidden = hasSrc;
    placeBtn.disabled = !hasSrc || busy;
    saveBtn.disabled = !hasSrc || busy;
  }

  function renderPreviewNow() {
    renderTimer = null;
    const ctx = previewCanvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, STICKER_OUTPUT_SIZE, STICKER_OUTPUT_SIZE);
    if (!sourceImageData) {
      lastRendered = null;
      return;
    }
    try {
      const res = pixelizeImageData(sourceImageData.data, sourceImageData.width, sourceImageData.height, state);
      lastRendered = res;
      const imgData = ctx.createImageData(STICKER_OUTPUT_SIZE, STICKER_OUTPUT_SIZE);
      imgData.data.set(res.outputData);
      ctx.imageSmoothingEnabled = false;
      ctx.putImageData(imgData, 0, 0);
    } catch {
      onNotice?.('Não foi possível pré-visualizar a figurinha.');
    }
  }

  function schedulePreview() {
    if (!sourceImageData) return;
    if (renderTimer) clearTimeout(renderTimer);
    renderTimer = setTimeout(renderPreviewNow, 24);
  }

  async function loadBlob(blob, title = '') {
    try {
      sourceImageData = await loadBlobToSourceCanvas(blob);
      sourceTitle = typeof title === 'string' ? title : '';
      if (!nameInput.value && sourceTitle) {
        nameInput.value = sourceTitle.replace(/\.[^.]+$/, '').slice(0, 40);
      }
      syncUi();
      renderPreviewNow();
    } catch (err) {
      onNotice?.(err?.message || 'Não foi possível carregar esta imagem.');
    }
  }

  async function handlePasteButton() {
    if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.read === 'function') {
      try {
        const items = await navigator.clipboard.read();
        for (const item of items) {
          const imgType = item.types.find((t) => t.startsWith('image/'));
          if (imgType) {
            const blob = await item.getType(imgType);
            await loadBlob(blob, 'Print colado');
            return;
          }
        }
        onNotice?.('Nenhuma imagem encontrada na área de transferência.');
        return;
      } catch {
        onNotice?.('Aperte Ctrl+V com a gaveta aberta para colar sua imagem.');
        return;
      }
    }
    onNotice?.('Aperte Ctrl+V para colar uma imagem da área de transferência.');
  }

  async function exportAndDispatch(handler) {
    if (busy || !sourceImageData || typeof handler !== 'function') return;
    busy = true;
    syncUi();
    try {
      const exported = await pixelizeImageToSticker(sourceImageData, state);
      await handler({
        blob: exported.blob,
        width: exported.width,
        height: exported.height,
        aspect: exported.aspect,
        title: cleanStickerName(),
        options: exported.options,
      });
    } catch {
      onNotice?.('Não foi possível exportar a figurinha 16-bit.');
    } finally {
      busy = false;
      syncUi();
    }
  }

  fileInput.addEventListener('change', () => {
    const f = fileInput.files?.[0];
    fileInput.value = '';
    if (f) loadBlob(f, f.name);
  });

  tolSlider.addEventListener('input', () => {
    state.bgTolerance = Math.max(0, Math.min(80, Math.round(Number(tolSlider.value) || 0)));
    tolValue.textContent = `Tol ${state.bgTolerance}`;
    schedulePreview();
  });

  // Suporte a arrastar imagem diretamente sobre a prévia
  previewWrap.addEventListener('dragover', (ev) => {
    if (!ev.dataTransfer?.types?.includes('Files')) return;
    ev.preventDefault();
    ev.stopPropagation();
    previewWrap.classList.add('is-drop');
  });
  previewWrap.addEventListener('dragleave', () => {
    previewWrap.classList.remove('is-drop');
  });
  previewWrap.addEventListener('drop', (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    previewWrap.classList.remove('is-drop');
    const f = ev.dataTransfer?.files?.[0];
    if (f) loadBlob(f, f.name);
  });

  // Suporte a Ctrl+V enquanto o criador estiver montado no DOM
  const onDocumentPaste = (ev) => {
    if (!root.isConnected) return;
    const files = ev.clipboardData?.files;
    const imgFile = files && [...files].find((f) => f.type.startsWith('image/'));
    if (!imgFile) return;
    ev.preventDefault();
    ev.stopPropagation();
    loadBlob(imgFile, imgFile.name || 'Print colado');
  };
  doc.addEventListener('paste', onDocumentPaste);

  syncUi();

  root.loadBlob = loadBlob;
  root.getOptions = () => sanitizeStickerOptions(state);
  root.getLastPreview = () => lastRendered;
  root.destroy = () => {
    if (renderTimer) {
      clearTimeout(renderTimer);
      renderTimer = null;
    }
    doc.removeEventListener('paste', onDocumentPaste);
    sourceImageData = null;
    lastRendered = null;
  };

  return root;
}
