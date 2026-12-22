export const CAM_MAX_CHARS = 7000;
const eco = { width: 144, fps: 6 };
const balanced = { width: 240, fps: 9 };
const detail = { width: 320, fps: 8 };
const motion = { width: 192, fps: 10 };
const enhanced = { width: 320, fps: 10 };

export function frameLimit(max) {
  return Number.isSafeInteger(max) ? Math.min(max, CAM_MAX_CHARS) : CAM_MAX_CHARS;
}

export function cameraProfile(mode, { restricted, dedicated }) {
  if (restricted || mode === 'eco') return eco;
  if (mode === 'motion') return motion;
  if (mode === 'detail') return detail;
  return dedicated ? enhanced : balanced;
}

function blobFor(canvas, mime, quality) {
  return new Promise(resolve => canvas.toBlob(resolve, mime, quality));
}
function asUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

// Não faça toDataURL síncrono no caminho de toque. No máximo um quadro em voo.
// O segundo canvas só é usado para cenas densas, quando reduzir a resolução é necessário.
export function cameraEncoder() {
  const reduced = document.createElement('canvas');
  const draw = reduced.getContext('2d');
  let mime = 'image/webp';
  let nextQuality = 0.68;
  return async function encode(canvas, maxChars, fps, current, dedicated) {
    // Clientes antigos mantêm o teto agregado original de 7 quadros de 7 mil caracteres/s.
    const limit = !dedicated ? Math.floor(maxChars * Math.min(1, 7 / fps)) : maxChars;
    if (limit < 256) return;
    const maxBytes = Math.floor((limit - 23) / 4) * 3;
    const width = canvas.width;
    let quality = nextQuality;
    for (let pass = 0; pass < 3; pass++) {
      if (!current()) return;
      const w = pass === 0 ? width : pass === 1 ? Math.min(224, width) : Math.min(120, width);
      const input = w === width ? canvas : reduced;
      if (input === reduced) {
        reduced.width = w;
        reduced.height = w * 3 / 4;
        draw.drawImage(canvas, 0, 0, w, reduced.height);
      }
      let blob = await blobFor(input, mime, quality);
      if (blob?.type !== mime && mime === 'image/webp' && current()) {
        mime = 'image/jpeg';
        blob = await blobFor(input, mime, quality);
      }
      if (!current() || blob?.type !== mime) return;
      if (blob.size && blob.size <= maxBytes) {
        if (!pass && blob.size < maxBytes * 0.72) nextQuality = Math.min(0.8, quality + 0.04);
        const data = await asUrl(blob);
        return { data, width: input.width, height: input.height };
      }
      nextQuality = Math.max(0.42, nextQuality - 0.08);
      quality = pass ? 0.23 : 0.39;
    }
  };
}
