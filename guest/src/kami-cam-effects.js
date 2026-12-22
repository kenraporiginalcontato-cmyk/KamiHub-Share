// Efeitos processados antes da compressão. A imagem enviada já contém o tratamento.
export const EXTRA_CAM_STYLES = Object.freeze([
  ['sketch', 'Grafite'], ['comic', 'HQ'], ['outline', 'Luz negra'],
  ['pop', 'Pop art'], ['prism', 'Prisma'], ['twin', 'Gêmeos'],
  ['sunset', 'Pôr do sol'], ['mist', 'Lavanda'],
]);

const shade = (pixels, at) => (pixels[at] * 77 + pixels[at + 1] * 150 + pixels[at + 2] * 29) >> 8;
const POP_PALETTES = [
  [54, 17, 104, 255, 201, 40], [18, 34, 92, 245, 97, 160],
  [115, 13, 77, 90, 255, 215], [23, 35, 86, 195, 177, 255],
];

export function applyExtraEffect(pixels, w, h, effect) {
  if (effect === 'twin') {
    for (let y = 0; y < h; y++) {
      const start = y * w * 4;
      for (let x = 0; x < (w >> 1); x++) {
        const from = start + 4 * x;
        const to = start + 4 * (w - x - 1);
        pixels[to] = pixels[from];
        pixels[to + 1] = pixels[from + 1];
        pixels[to + 2] = pixels[from + 2];
      }
    }
  } else if (effect === 'pop') {
    // Um mapa de luminância é suficiente para recompor os quatro quadrantes.
    const mono = new Uint8Array(w * h);
    for (let p = 0; p < mono.length; p++) mono[p] = shade(pixels, p * 4);
    for (let y = 0; y < h; y++) {
      const row = ((2 * y) % h) * w;
      for (let x = 0; x < w; x++) {
        const at = (y * w + x) * 4;
        const pal = POP_PALETTES[(2 * y >= h ? 2 : 0) + (2 * x >= w ? 1 : 0)];
        const light = Math.min(1, Math.floor(mono[row + (2 * x % w)] / 64) / 3);
        for (let c = 0; c < 3; c++) pixels[at + c] = pal[c] + (pal[c + 3] - pal[c]) * light;
      }
    }
  } else if (effect === 'sketch' || effect === 'comic' || effect === 'outline') {
    // Vizinhos à direita e abaixo ainda contêm os pixels originais.
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const light = shade(pixels, i);
        const edge = Math.abs(light - shade(pixels, x < w - 1 ? i + 4 : i)) +
          Math.abs(light - shade(pixels, y < h - 1 ? i + 4 * w : i));
        if (effect === 'sketch') {
          const ink = 200 + light * 0.21 - edge * 3.8;
          pixels[i] = ink + 4;
          pixels[i + 1] = ink;
          pixels[i + 2] = ink - 11;
        } else if (effect === 'comic') {
          for (let c = 0; c < 3; c++) pixels[i + c] = edge > 42 ? 18 : Math.round(pixels[i + c] / 56) * 56 + 6;
        } else {
          pixels[i] = 12 + edge * (light > 125 ? 1 : 4);
          pixels[i + 1] = 8 + edge * (light > 125 ? 4 : 1);
          pixels[i + 2] = 44 + edge * 6;
        }
      }
    }
  } else if (effect === 'prism') {
    const step = Math.max(1, Math.round(w * 0.016));
    for (let y = 0; y < h; y++) {
      const start = y * w * 4;
      const end = start + w * 4;
      for (let i = start; i < end - step * 4; i += 4) pixels[i] = pixels[i + step * 4];
      for (let i = end - 2; i >= start + step * 4; i -= 4) pixels[i] = pixels[i - step * 4];
    }
  } else if (effect === 'sunset' || effect === 'mist') {
    const mist = effect === 'mist';
    for (let i = 0; i < pixels.length; i += 4) {
      const light = shade(pixels, i);
      pixels[i] = mist ? pixels[i] * 0.74 + light * 0.15 + 31 : pixels[i] * 1.08 + light * 0.12;
      pixels[i + 1] = mist ? pixels[i + 1] * 0.7 + light * 0.12 + 21 : pixels[i + 1] * 0.88 + 12;
      pixels[i + 2] = mist ? pixels[i + 2] * 0.78 + light * 0.13 + 49 : pixels[i + 2] * 0.6 + (255 - light) * 0.19;
    }
  }
  return pixels;
}
