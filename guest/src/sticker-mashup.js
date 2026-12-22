// Mashup / Fusão de 2 Figurinhas ou Fotos 16-bit (KamiHub v1.8.0)
// Permite compor Camada 1 (Base) + Camada 2 (Por cima arrastável) com escala, giro, espelho,
// remoção de fundo branco/cantos e pixelização 16-bit instantânea.

import { pixelizeImageData } from './sticker-creator.js?v=190';

export const MASHUP_DEFAULT_SIZE = 256;

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

export function sanitizeMashupOptions(raw = {}) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const size = clamp(Math.round(Number.isFinite(src.size) ? src.size : MASHUP_DEFAULT_SIZE), 64, 512);
  const x = clamp(Number.isFinite(src.x) ? src.x : 0.5, -0.5, 1.5);
  const y = clamp(Number.isFinite(src.y) ? src.y : 0.5, -0.5, 1.5);
  const scale = clamp(Number.isFinite(src.scale) ? src.scale : 0.55, 0.15, 2.0);
  const rot = Number.isFinite(src.rot) ? clamp(Math.round(src.rot), -360, 360) : 0;
  const flipX = Boolean(src.flipX);
  const removeBg = Boolean(src.removeBg);
  const pixelize16 = Boolean(src.pixelize16);
  const bgTolerance = clamp(Math.round(Number.isFinite(src.bgTolerance) ? src.bgTolerance : 32), 0, 80);
  return { size, x, y, scale, rot, flipX, removeBg, pixelize16, bgTolerance };
}

function removeRgbaCornerBackground(rgba, w, h, tolerance) {
  const maxDist = tolerance * 2.4;
  const maxDistSq = maxDist * maxDist;
  const visited = new Uint8Array(w * h);
  const qx = new Int32Array(w * h);
  const qy = new Int32Array(w * h);
  const corners = [[0, 0], [w - 1, 0], [0, h - 1], [w - 1, h - 1]];

  for (const [cx, cy] of corners) {
    const start = cy * w + cx;
    if (visited[start]) continue;
    const sIdx = start * 4;
    if (rgba[sIdx + 3] < 16) continue;
    const sr = rgba[sIdx];
    const sg = rgba[sIdx + 1];
    const sb = rgba[sIdx + 2];

    let head = 0;
    let tail = 0;
    visited[start] = 1;
    qx[tail] = cx;
    qy[tail] = cy;
    tail += 1;

    while (head < tail) {
      const px = qx[head];
      const py = qy[head];
      head += 1;
      const idx = (py * w + px) * 4;
      rgba[idx] = 0;
      rgba[idx + 1] = 0;
      rgba[idx + 2] = 0;
      rgba[idx + 3] = 0;

      const neighbors = [[px - 1, py], [px + 1, py], [px, py - 1], [px, py + 1]];
      for (let k = 0; k < 4; k += 1) {
        const nx = neighbors[k][0];
        const ny = neighbors[k][1];
        if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
        const nPos = ny * w + nx;
        if (visited[nPos]) continue;
        const nIdx = nPos * 4;
        if (rgba[nIdx + 3] < 16) {
          visited[nPos] = 1;
          continue;
        }
        const dr = rgba[nIdx] - sr;
        const dg = rgba[nIdx + 1] - sg;
        const db = rgba[nIdx + 2] - sb;
        if (dr * dr + dg * dg + db * db <= maxDistSq) {
          visited[nPos] = 1;
          qx[tail] = nx;
          qy[tail] = ny;
          tail += 1;
        }
      }
    }
  }
}

function getSourceDimensions(img) {
  if (!img || typeof img !== 'object') return null;
  const w = Number(img.naturalWidth || img.videoWidth || img.width || 0);
  const h = Number(img.naturalHeight || img.videoHeight || img.height || 0);
  if (!(w > 0 && h > 0)) return null;
  return { w, h };
}

function isRawRgbaSource(img) {
  return Boolean(img && typeof img === 'object' && img.data && typeof img.data.length === 'number' &&
    Number(img.width) > 0 && Number(img.height) > 0 && typeof img.getContext !== 'function');
}

function drawContainToCtx(ctx, img, boxW, boxH) {
  const dims = getSourceDimensions(img);
  if (!dims) return;
  const k = Math.min(boxW / dims.w, boxH / dims.h);
  const dw = dims.w * k;
  const dh = dims.h * k;
  const dx = (boxW - dw) / 2;
  const dy = (boxH - dh) / 2;
  ctx.drawImage(img, dx, dy, dw, dh);
}

function blendPixelOver(dst, dIdx, sr, sg, sb, sa) {
  if (sa <= 0) return;
  if (sa >= 255) {
    dst[dIdx] = sr;
    dst[dIdx + 1] = sg;
    dst[dIdx + 2] = sb;
    dst[dIdx + 3] = 255;
    return;
  }
  const aSrc = sa / 255;
  const aDst = dst[dIdx + 3] / 255;
  const aOut = aSrc + aDst * (1 - aSrc);
  if (aOut <= 0) return;
  dst[dIdx] = Math.round((sr * aSrc + dst[dIdx] * aDst * (1 - aSrc)) / aOut);
  dst[dIdx + 1] = Math.round((sg * aSrc + dst[dIdx + 1] * aDst * (1 - aSrc)) / aOut);
  dst[dIdx + 2] = Math.round((sb * aSrc + dst[dIdx + 2] * aDst * (1 - aSrc)) / aOut);
  dst[dIdx + 3] = Math.round(aOut * 255);
}

function composeHeadlessRgba(baseImg, overlayImg, opts) {
  const size = opts.size;
  const out = new Uint8ClampedArray(size * size * 4);

  if (isRawRgbaSource(baseImg)) {
    const bw = Math.floor(baseImg.width);
    const bh = Math.floor(baseImg.height);
    const k = Math.min(size / bw, size / bh);
    const dw = Math.max(1, Math.round(bw * k));
    const dh = Math.max(1, Math.round(bh * k));
    const ox = Math.floor((size - dw) / 2);
    const oy = Math.floor((size - dh) / 2);
    for (let y = 0; y < dh; y += 1) {
      const sy = Math.min(bh - 1, Math.floor((y * bh) / dh));
      for (let x = 0; x < dw; x += 1) {
        const sx = Math.min(bw - 1, Math.floor((x * bw) / dw));
        const sIdx = (sy * bw + sx) * 4;
        const dIdx = ((oy + y) * size + (ox + x)) * 4;
        blendPixelOver(out, dIdx, baseImg.data[sIdx], baseImg.data[sIdx + 1], baseImg.data[sIdx + 2], baseImg.data[sIdx + 3]);
      }
    }
  }

  if (isRawRgbaSource(overlayImg)) {
    const ow = Math.floor(overlayImg.width);
    const oh = Math.floor(overlayImg.height);
    const ovData = new Uint8ClampedArray(overlayImg.data);
    if (opts.removeBg) {
      removeRgbaCornerBackground(ovData, ow, oh, opts.bgTolerance);
    }
    const maxDim = Math.max(ow, oh);
    const targetSpan = size * opts.scale;
    const dw = (ow / maxDim) * targetSpan;
    const dh = (oh / maxDim) * targetSpan;
    const cx = opts.x * size;
    const cy = opts.y * size;
    const rad = (-opts.rot * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);

    for (let py = 0; py < size; py += 1) {
      for (let px = 0; px < size; px += 1) {
        const dx = px + 0.5 - cx;
        const dy = py + 0.5 - cy;
        let lx = dx * cos - dy * sin;
        const ly = dx * sin + dy * cos;
        if (opts.flipX) lx = -lx;
        const u = lx / dw + 0.5;
        const v = ly / dh + 0.5;
        if (u < 0 || u >= 1 || v < 0 || v >= 1) continue;
        const sx = Math.min(ow - 1, Math.floor(u * ow));
        const sy = Math.min(oh - 1, Math.floor(v * oh));
        const sIdx = (sy * ow + sx) * 4;
        const dIdx = (py * size + px) * 4;
        blendPixelOver(out, dIdx, ovData[sIdx], ovData[sIdx + 1], ovData[sIdx + 2], ovData[sIdx + 3]);
      }
    }
  }

  if (opts.pixelize16) {
    const pxRes = pixelizeImageData(out, size, size, {
      gridSize: 64,
      crop: 'full',
      removeBg: false,
      palette: 'vivid',
      outline: 'black',
    });
    if (size === pxRes.outputSize) {
      out.set(pxRes.outputData);
    } else {
      const pSize = pxRes.outputSize;
      for (let y = 0; y < size; y += 1) {
        const sy = Math.floor((y * pSize) / size);
        for (let x = 0; x < size; x += 1) {
          const sx = Math.floor((x * pSize) / size);
          const sIdx = (sy * pSize + sx) * 4;
          const dIdx = (y * size + x) * 4;
          out[dIdx] = pxRes.outputData[sIdx];
          out[dIdx + 1] = pxRes.outputData[sIdx + 1];
          out[dIdx + 2] = pxRes.outputData[sIdx + 2];
          out[dIdx + 3] = pxRes.outputData[sIdx + 3];
        }
      }
    }
  }

  return { width: size, height: size, data: out };
}

/**
 * Compõe Camada 1 (baseImg) + Camada 2 (overlayImg) com posição, escala, rotação, espelho,
 * remoção opcional de fundo da camada 2 e pixelização 16-bit opcional.
 * Funciona tanto no navegador (retorna `<canvas>`) quanto em Node headless (retorna `{ width, height, data }`).
 */
export function composeMashupCanvas(baseImg, overlayImg, rawOpts = {}) {
  const opts = sanitizeMashupOptions(rawOpts);
  const size = opts.size;

  const canDomCanvas = Boolean(
    (rawOpts?.canvas && typeof rawOpts.canvas.getContext === 'function') ||
    (typeof document !== 'undefined' && typeof document.createElement === 'function' &&
      !isRawRgbaSource(baseImg) && !isRawRgbaSource(overlayImg)),
  );

  if (!canDomCanvas) {
    return composeHeadlessRgba(baseImg, overlayImg, opts);
  }

  const canvas = rawOpts?.canvas || document.createElement('canvas');
  if (canvas.width !== size) canvas.width = size;
  if (canvas.height !== size) canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  ctx.save();
  ctx.clearRect(0, 0, size, size);
  ctx.imageSmoothingEnabled = !opts.pixelize16;

  // Camada 1 (Base)
  if (baseImg) {
    drawContainToCtx(ctx, baseImg, size, size);
  }

  // Camada 2 (Sobreposta com remoção de fundo e transformações)
  if (overlayImg) {
    let drawSource = overlayImg;
    const dims = getSourceDimensions(overlayImg);
    if (dims && opts.removeBg) {
      const tmp = document.createElement('canvas');
      const maxTmp = Math.min(256, Math.max(dims.w, dims.h));
      const k = maxTmp / Math.max(dims.w, dims.h);
      tmp.width = Math.max(1, Math.round(dims.w * k));
      tmp.height = Math.max(1, Math.round(dims.h * k));
      const tCtx = tmp.getContext('2d');
      if (tCtx) {
        tCtx.drawImage(overlayImg, 0, 0, tmp.width, tmp.height);
        const imgData = tCtx.getImageData(0, 0, tmp.width, tmp.height);
        removeRgbaCornerBackground(imgData.data, tmp.width, tmp.height, opts.bgTolerance);
        tCtx.putImageData(imgData, 0, 0);
        drawSource = tmp;
      }
    }

    const srcDims = getSourceDimensions(drawSource);
    if (srcDims) {
      const maxDim = Math.max(srcDims.w, srcDims.h);
      const targetSpan = size * opts.scale;
      const dw = (srcDims.w / maxDim) * targetSpan;
      const dh = (srcDims.h / maxDim) * targetSpan;
      ctx.save();
      ctx.translate(opts.x * size, opts.y * size);
      if (opts.rot) ctx.rotate((opts.rot * Math.PI) / 180);
      if (opts.flipX) ctx.scale(-1, 1);
      ctx.drawImage(drawSource, -dw / 2, -dh / 2, dw, dh);
      ctx.restore();
    }
  }

  ctx.restore();

  // Pixelização 16-bit opcional sobre o resultado fundido
  if (opts.pixelize16 && typeof ctx.getImageData === 'function' && typeof ctx.putImageData === 'function') {
    const imgData = ctx.getImageData(0, 0, size, size);
    const pxRes = pixelizeImageData(imgData.data, size, size, {
      gridSize: 64,
      crop: 'full',
      removeBg: false,
      palette: 'vivid',
      outline: 'black',
    });
    const outData = ctx.createImageData(size, size);
    if (size === pxRes.outputSize) {
      outData.data.set(pxRes.outputData);
    } else {
      const pSize = pxRes.outputSize;
      for (let y = 0; y < size; y += 1) {
        const sy = Math.floor((y * pSize) / size);
        for (let x = 0; x < size; x += 1) {
          const sx = Math.floor((x * pSize) / size);
          const sIdx = (sy * pSize + sx) * 4;
          const dIdx = (y * size + x) * 4;
          outData.data[dIdx] = pxRes.outputData[sIdx];
          outData.data[dIdx + 1] = pxRes.outputData[sIdx + 1];
          outData.data[dIdx + 2] = pxRes.outputData[sIdx + 2];
          outData.data[dIdx + 3] = pxRes.outputData[sIdx + 3];
        }
      }
    }
    ctx.putImageData(outData, 0, 0);
  }

  return canvas;
}

function loadBlobToCanvas(blob) {
  return new Promise((resolve, reject) => {
    if (!(blob instanceof Blob) || !blob.type.startsWith('image/')) {
      reject(new Error('Envie uma imagem PNG, JPG, WebP ou GIF.'));
      return;
    }
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      try {
        const maxDim = 512;
        const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
        c.height = Math.max(1, Math.round((img.naturalHeight || 1) * scale));
        const ctx = c.getContext('2d');
        ctx.drawImage(img, 0, 0, c.width, c.height);
        resolve(c);
      } catch (err) {
        reject(err);
      } finally {
        URL.revokeObjectURL(url);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Não foi possível ler esta imagem.'));
    };
    img.src = url;
  });
}

function loadStickerUrlToCanvas(url, frames = 1) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      try {
        const fw = Math.max(1, Math.floor(img.naturalWidth / Math.max(1, frames)));
        const fh = Math.max(1, img.naturalHeight);
        const c = document.createElement('canvas');
        c.width = fw;
        c.height = fh;
        const ctx = c.getContext('2d');
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(img, 0, 0, fw, fh, 0, 0, fw, fh);
        resolve(c);
      } catch (err) {
        reject(err);
      }
    };
    img.onerror = () => reject(new Error('Não foi possível abrir a figurinha.'));
    img.src = url;
  });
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
 * Constrói o painel de Fusão / Mashup de 2 Figurinhas ou Fotos para a aba `🎲 Extras`.
 */
export function createStickerMashupPane({
  onPlace = null,
  onSaveSticker = null,
  listSavedStickers = null,
  onNotice = null,
} = {}) {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') return null;

  const doc = document;
  const root = makeEl(doc, 'div', 'smu-pane');
  root.setAttribute('role', 'region');
  root.setAttribute('aria-label', 'Fusão de 2 Figurinhas ou Fotos');

  const state = {
    baseImg: null,
    baseName: 'Nenhuma',
    overlayImg: null,
    overlayName: 'Nenhuma',
    x: 0.5,
    y: 0.5,
    scale: 0.58,
    rot: 0,
    flipX: false,
    removeBg: false,
    pixelize16: false,
    bgTolerance: 32,
    title: '',
    pickerTarget: null, // 'base' | 'overlay' | null
  };

  // Inputs de arquivo ocultos para Camada 1 e Camada 2
  const fileInputs = {};
  for (const slot of ['base', 'overlay']) {
    const inp = makeEl(doc, 'input', '');
    inp.type = 'file';
    inp.accept = 'image/png,image/jpeg,image/webp,image/gif';
    inp.hidden = true;
    inp.addEventListener('change', async () => {
      const f = inp.files?.[0];
      inp.value = '';
      if (!f) return;
      try {
        const c = await loadBlobToCanvas(f);
        setLayerImage(slot, c, f.name.replace(/\.[^.]+$/, '').slice(0, 24) || 'Imagem');
      } catch (err) {
        onNotice?.(err?.message || 'Não foi possível carregar a imagem.');
      }
    });
    fileInputs[slot] = inp;
  }

  async function pasteIntoLayer(slot) {
    try {
      if (!navigator.clipboard?.read) {
        onNotice?.('Use "Arquivo" ou "Minhas" para escolher a imagem.');
        return;
      }
      for (const item of await navigator.clipboard.read()) {
        const type = item.types.find((t) => t.startsWith('image/'));
        if (!type) continue;
        const blob = await item.getType(type);
        const c = await loadBlobToCanvas(blob);
        setLayerImage(slot, c, 'Print colado');
        return;
      }
      onNotice?.('Copie uma imagem antes de colar na camada.');
    } catch {
      onNotice?.('Não foi possível ler a área de transferência. Use "Arquivo".');
    }
  }

  // Prévia interativa com arraste direto da Camada 2
  const canvasWrap = makeEl(doc, 'div', 'smu-canvas-wrap');
  const previewCanvas = makeEl(doc, 'canvas', 'smu-canvas');
  previewCanvas.width = MASHUP_DEFAULT_SIZE;
  previewCanvas.height = MASHUP_DEFAULT_SIZE;
  previewCanvas.setAttribute('aria-label', 'Prévia da fusão — arraste para mover a camada 2');
  const emptyHint = makeEl(doc, 'div', 'smu-empty-hint');
  emptyHint.append(
    makeEl(doc, 'strong', '', 'Fusão 2× de Figurinhas'),
    makeEl(doc, 'span', '', 'Escolha Base + Por cima e arraste direto no quadro.'),
  );
  canvasWrap.append(previewCanvas, emptyHint);

  let dragging = null;
  previewCanvas.addEventListener('pointerdown', (ev) => {
    if (!state.overlayImg || ev.button !== 0) return;
    ev.preventDefault();
    previewCanvas.setPointerCapture(ev.pointerId);
    const r = previewCanvas.getBoundingClientRect();
    dragging = {
      pointerId: ev.pointerId,
      startX: ev.clientX,
      startY: ev.clientY,
      origX: state.x,
      origY: state.y,
      w: Math.max(1, r.width),
      h: Math.max(1, r.height),
    };
  });
  previewCanvas.addEventListener('pointermove', (ev) => {
    if (!dragging || dragging.pointerId !== ev.pointerId) return;
    ev.preventDefault();
    state.x = clamp(dragging.origX + (ev.clientX - dragging.startX) / dragging.w, -0.2, 1.2);
    state.y = clamp(dragging.origY + (ev.clientY - dragging.startY) / dragging.h, -0.2, 1.2);
    renderPreview();
  });
  const endDrag = (ev) => {
    if (!dragging || dragging.pointerId !== ev.pointerId) return;
    if (previewCanvas.hasPointerCapture(ev.pointerId)) previewCanvas.releasePointerCapture(ev.pointerId);
    dragging = null;
  };
  previewCanvas.addEventListener('pointerup', endDrag);
  previewCanvas.addEventListener('pointercancel', endDrag);

  // Seletores de Camada 1 (Base) e Camada 2 (Por cima)
  const layersRow = makeEl(doc, 'div', 'smu-layers');
  const layerNameEls = {};

  function buildLayerBox(slot, heading) {
    const box = makeEl(doc, 'div', 'smu-layer-box');
    const head = makeEl(doc, 'div', 'smu-layer-head');
    head.append(makeEl(doc, 'strong', '', heading));
    const nameEl = makeEl(doc, 'span', 'smu-layer-name', 'Vazio');
    layerNameEls[slot] = nameEl;
    head.append(nameEl);

    const btns = makeEl(doc, 'div', 'smu-layer-btns');
    btns.append(
      makeBtn(doc, 'smu-mini-btn', '📁 Foto', () => fileInputs[slot].click(), `Escolher imagem para ${heading}`),
      makeBtn(doc, 'smu-mini-btn', '📋 Colar', () => pasteIntoLayer(slot), `Colar print em ${heading}`),
      makeBtn(doc, 'smu-mini-btn', '★ Salvas', () => openPicker(slot), `Escolher figurinha salva para ${heading}`),
    );
    box.append(head, btns);
    return box;
  }

  layersRow.append(
    buildLayerBox('base', '1 · Base'),
    buildLayerBox('overlay', '2 · Por cima'),
  );

  // Gaveta inline de figurinhas salvas / pacote
  const pickerDrawer = makeEl(doc, 'div', 'smu-picker-drawer');
  pickerDrawer.hidden = true;
  const pickerUrls = [];
  function clearPickerUrls() {
    while (pickerUrls.length) URL.revokeObjectURL(pickerUrls.pop());
  }

  async function openPicker(slot) {
    if (state.pickerTarget === slot && !pickerDrawer.hidden) {
      closePicker();
      return;
    }
    state.pickerTarget = slot;
    pickerDrawer.hidden = false;
    pickerDrawer.replaceChildren(makeEl(doc, 'div', 'smu-picker-empty', 'Carregando figurinhas…'));
    clearPickerUrls();

    try {
      const items = typeof listSavedStickers === 'function' ? await listSavedStickers() : [];
      if (state.pickerTarget !== slot) return;
      const head = makeEl(doc, 'div', 'smu-picker-head');
      head.append(
        makeEl(doc, 'span', '', slot === 'base' ? 'Escolher Base (Camada 1)' : 'Escolher Por cima (Camada 2)'),
        makeBtn(doc, 'smu-picker-close', '×', closePicker, 'Fechar lista'),
      );
      const grid = makeEl(doc, 'div', 'smu-picker-grid');
      const usable = (Array.isArray(items) ? items : []).filter((it) => it && (it.blob?.type?.startsWith('image/') || it.stickerUrl));
      if (!usable.length) {
        pickerDrawer.replaceChildren(head, makeEl(doc, 'div', 'smu-picker-empty', 'Nenhuma figurinha salva ainda. Use "Foto" ou "Colar"!'));
        return;
      }
      for (const entry of usable.slice(0, 18)) {
        const tile = makeBtn(doc, 'smu-picker-tile', '', async () => {
          try {
            const c = entry.blob
              ? await loadBlobToCanvas(entry.blob)
              : await loadStickerUrlToCanvas(entry.stickerUrl, entry.frames || 1);
            setLayerImage(slot, c, (entry.title || 'Figurinha').slice(0, 20));
            closePicker();
          } catch {
            onNotice?.('Não foi possível abrir esta figurinha.');
          }
        }, entry.title || 'Usar figurinha');

        const img = makeEl(doc, 'img', 'smu-picker-thumb');
        img.alt = '';
        if (entry.blob) {
          const u = URL.createObjectURL(entry.blob);
          pickerUrls.push(u);
          img.src = u;
        } else {
          img.src = entry.stickerUrl;
        }
        tile.append(img);
        grid.append(tile);
      }
      pickerDrawer.replaceChildren(head, grid);
    } catch {
      pickerDrawer.replaceChildren(makeEl(doc, 'div', 'smu-picker-empty', 'Não foi possível ler suas figurinhas.'));
    }
  }

  function closePicker() {
    state.pickerTarget = null;
    pickerDrawer.hidden = true;
    clearPickerUrls();
    pickerDrawer.replaceChildren();
  }

  // Controles de ajuste da Camada 2
  const controls = makeEl(doc, 'div', 'smu-controls');

  const scaleRow = makeEl(doc, 'label', 'smu-slider-row');
  scaleRow.append(makeEl(doc, 'span', 'smu-slider-lbl', 'Escala'));
  const scaleSlider = makeEl(doc, 'input', 'smu-slider');
  scaleSlider.type = 'range';
  scaleSlider.min = '20';
  scaleSlider.max = '150';
  scaleSlider.value = String(Math.round(state.scale * 100));
  const scaleVal = makeEl(doc, 'span', 'smu-slider-val', `${Math.round(state.scale * 100)}%`);
  scaleRow.append(scaleSlider, scaleVal);

  const rotRow = makeEl(doc, 'label', 'smu-slider-row');
  rotRow.append(makeEl(doc, 'span', 'smu-slider-lbl', 'Girar'));
  const rotSlider = makeEl(doc, 'input', 'smu-slider');
  rotSlider.type = 'range';
  rotSlider.min = '-180';
  rotSlider.max = '180';
  rotSlider.value = '0';
  const rotVal = makeEl(doc, 'span', 'smu-slider-val', '0°');
  rotRow.append(rotSlider, rotVal);

  const toggles = makeEl(doc, 'div', 'smu-toggles');
  const flipBtn = makeBtn(doc, 'smu-toggle-btn', '⇄ Espelhar', () => {
    state.flipX = !state.flipX;
    syncUi();
  }, 'Espelhar camada 2');
  const bgBtn = makeBtn(doc, 'smu-toggle-btn', '✂ Sem Fundo', () => {
    state.removeBg = !state.removeBg;
    syncUi();
  }, 'Remover fundo claro da camada 2');
  const pxBtn = makeBtn(doc, 'smu-toggle-btn', '👾 16-bit', () => {
    state.pixelize16 = !state.pixelize16;
    syncUi();
  }, 'Pixelizar fusão em 16-bit');
  const centerBtn = makeBtn(doc, 'smu-toggle-btn', '◎ Centro', () => {
    state.x = 0.5;
    state.y = 0.5;
    state.rot = 0;
    rotSlider.value = '0';
    syncUi();
  }, 'Centralizar camada 2');
  toggles.append(flipBtn, bgBtn, pxBtn, centerBtn);

  controls.append(scaleRow, rotRow, toggles);

  // Nome opcional + Ações finais
  const titleInput = makeEl(doc, 'input', 'smu-title-input');
  titleInput.type = 'text';
  titleInput.maxLength = 40;
  titleInput.placeholder = 'Nome da fusão (opcional)...';
  titleInput.setAttribute('aria-label', 'Nome da fusão');
  titleInput.addEventListener('input', () => {
    state.title = titleInput.value.replace(/[\u0000-\u001F\u007F<>]/g, '').trim().slice(0, 40);
  });

  let busy = false;
  async function exportAndRun(fn) {
    if (busy || typeof fn !== 'function') return;
    if (!state.baseImg && !state.overlayImg) {
      onNotice?.('Escolha pelo menos uma imagem antes de enviar.');
      return;
    }
    busy = true;
    placeBtn.disabled = true;
    if (saveBtn) saveBtn.disabled = true;
    try {
      const outCanvas = composeMashupCanvas(state.baseImg, state.overlayImg, state);
      const blob = await new Promise((resolve) => outCanvas.toBlob((b) => resolve(b || null), 'image/png'));
      if (!blob) throw new Error('Falha ao gerar PNG');
      const title = state.title || 'Fusão 16-bit';
      await fn({ blob, title, width: MASHUP_DEFAULT_SIZE, height: MASHUP_DEFAULT_SIZE, aspect: 1 });
    } catch {
      onNotice?.('Não foi possível finalizar a fusão das imagens.');
    } finally {
      busy = false;
      syncActionDisabled();
    }
  }

  const actions = makeEl(doc, 'div', 'smu-actions');
  const placeBtn = makeBtn(doc, 'smu-btn-primary', '▶ Colocar no Palco', () => exportAndRun(onPlace), 'Colocar fusão no palco');
  actions.append(placeBtn);
  let saveBtn = null;
  if (typeof onSaveSticker === 'function') {
    saveBtn = makeBtn(doc, 'smu-btn-secondary', '★ Salvar em Minhas', () => exportAndRun(onSaveSticker), 'Salvar fusão em Minhas');
    actions.append(saveBtn);
  }

  root.append(canvasWrap, layersRow, pickerDrawer, controls, titleInput, actions, fileInputs.base, fileInputs.overlay);

  function setLayerImage(slot, canvas, name) {
    if (slot === 'base') {
      state.baseImg = canvas;
      state.baseName = name;
    } else {
      state.overlayImg = canvas;
      state.overlayName = name;
    }
    syncUi();
  }

  function syncActionDisabled() {
    const hasAny = Boolean(state.baseImg || state.overlayImg);
    placeBtn.disabled = busy || !hasAny;
    if (saveBtn) saveBtn.disabled = busy || !hasAny;
  }

  function renderPreview() {
    composeMashupCanvas(state.baseImg, state.overlayImg, { ...state, canvas: previewCanvas });
  }

  function syncUi() {
    const hasAny = Boolean(state.baseImg || state.overlayImg);
    emptyHint.hidden = hasAny;
    layerNameEls.base.textContent = state.baseImg ? state.baseName : 'Vazio';
    layerNameEls.overlay.textContent = state.overlayImg ? state.overlayName : 'Vazio';
    flipBtn.setAttribute('aria-pressed', String(state.flipX));
    bgBtn.setAttribute('aria-pressed', String(state.removeBg));
    pxBtn.setAttribute('aria-pressed', String(state.pixelize16));
    scaleVal.textContent = `${Math.round(state.scale * 100)}%`;
    rotVal.textContent = `${state.rot}°`;
    syncActionDisabled();
    renderPreview();
  }

  scaleSlider.addEventListener('input', () => {
    state.scale = clamp(Number(scaleSlider.value) / 100, 0.15, 2.0);
    syncUi();
  });
  rotSlider.addEventListener('input', () => {
    state.rot = clamp(Math.round(Number(rotSlider.value)), -180, 180);
    syncUi();
  });

  syncUi();

  root.destroy = () => {
    closePicker();
  };

  return root;
}
