import { Raster, renderAvatar, renderSpriteGrid, toCanvas, validateRecipe } from './kami_ai_studio.js?v=133';

const COLOR_KEYS = ['primary', 'secondary', 'accent', 'eyes', 'bg', 'hat', 'accessory'];
const HEX_RE = /^#[\da-f]{6}$/i;

function readModularSprite(raw) {
  if (typeof raw.species !== 'string' || !raw.species.trim()) return null;
  if (raw.size !== undefined && ![32, 48, 64].includes(raw.size)) return null;
  const candidate = {
    tool: 'sprite',
    mode: 'modular',
    size: raw.size ?? 32,
    species: raw.species.trim(),
  };
  for (const key of ['expression', 'hat', 'accessory', 'bgStyle', 'frame']) {
    if (raw[key] !== undefined && raw[key] !== null && raw[key] !== '') {
      if (typeof raw[key] !== 'string') return null;
      candidate[key] = raw[key].trim();
    }
  }
  if (raw.colors !== undefined && raw.colors !== null) {
    if (typeof raw.colors !== 'object' || Array.isArray(raw.colors)) return null;
    const cleanColors = {};
    for (const [k, v] of Object.entries(raw.colors)) {
      if (v === null || v === undefined || v === '') continue;
      if (!COLOR_KEYS.includes(k) || typeof v !== 'string' || !HEX_RE.test(v)) return null;
      cleanColors[k] = v.toLowerCase();
    }
    if (Object.keys(cleanColors).length) candidate.colors = cleanColors;
  }
  if (raw.scales !== undefined) {
    if (!Array.isArray(raw.scales) || !raw.scales.length || raw.scales.length > 4) return null;
    candidate.scales = raw.scales;
  }
  const result = validateRecipe(candidate);
  if (!result.ok || result.tool !== 'sprite' || result.warnings.length || !result.recipe.species) {
    return null;
  }
  const r = result.recipe;
  const canonical = {
    tool: 'sprite',
    mode: 'modular',
    size: raw.size ?? 32,
    species: r.species,
  };
  if (r.expression) canonical.expression = r.expression;
  if (r.hat) canonical.hat = r.hat;
  if (r.accessory) canonical.accessory = r.accessory;
  if (r.bgStyle) canonical.bgStyle = r.bgStyle;
  if (r.frame) canonical.frame = r.frame;
  if (r.colors && typeof r.colors === 'object') {
    const cleanColors = {};
    for (const k of COLOR_KEYS) {
      if (typeof r.colors[k] === 'string' && HEX_RE.test(r.colors[k])) {
        cleanColors[k] = r.colors[k].toLowerCase();
      }
    }
    if (Object.keys(cleanColors).length) canonical.colors = cleanColors;
  }
  return canonical;
}

export function readSprite(raw) {
  if (!raw || raw.tool !== 'sprite') return null;
  if (raw.mode && !['rows', 'modular'].includes(raw.mode)) return null;
  const isModular =
    raw.mode === 'modular' ||
    (!raw.mode && typeof raw.species === 'string' && raw.species.trim().length > 0 && !Array.isArray(raw.rows));
  if (isModular) return raw.rows !== undefined || raw.palette !== undefined ? null : readModularSprite(raw);

  const size = raw.size ?? 16;
  if (![16, 32].includes(size) || !Array.isArray(raw.rows) || raw.rows.length !== size ||
      !raw.palette || typeof raw.palette !== 'object') return null;
  const keys = Object.keys(raw.palette);
  if (keys.length < 1 || keys.length > 24 || !keys.every(key => /^[!-~]$/.test(key) && key !== '.' &&
      typeof raw.palette[key] === 'string' && HEX_RE.test(raw.palette[key]))) return null;
  if (!raw.rows.every(row => typeof row === 'string' && row.length === size &&
      [...row].every(ch => ch === '.' || Object.hasOwn(raw.palette, ch))) || !raw.rows.some(row => /[^.]/.test(row))) return null;
  const palette = Object.fromEntries(keys.sort().map(k => [k, raw.palette[k].toLowerCase()]));
  const result = validateRecipe({ tool: 'sprite', mode: 'rows', size, rows: raw.rows, palette, outline: true, bevel: raw.bevel === true });
  if (!result.ok || result.tool !== 'sprite') return null;
  // Rows are also the wire format for v1 peers. Keep the original field order
  // and defaults because saved profiles derive their avatar ID from this JSON.
  return { size, rows: raw.rows, palette, outline: true, bevel: raw.bevel === true,
    scales: [1, 4, 8], tool: 'sprite' };
}

export function spriteId(recipe) {
  let hash = 2166136261;
  for (const ch of JSON.stringify(recipe)) hash = Math.imul(hash ^ ch.charCodeAt(0), 16777619);
  return 'kami-' + (hash >>> 0).toString(16).padStart(8, '0');
}

export function spriteRaster(recipe) {
  if (recipe?.mode === 'modular' || (!Array.isArray(recipe?.rows) && recipe?.species)) {
    return renderAvatar(recipe);
  }
  const size = recipe.size;
  const raster = renderSpriteGrid({ ...recipe, outline: true });
  const fitted = new Raster(size, size);
  const touchesEdge = recipe.rows.some((row, y) => (y === 0 || y === size - 1)
    ? /[^.]/.test(row) : row[0] !== '.' || row[size - 1] !== '.');
  if (!touchesEdge) fitted.paste(raster, -1, -1);
  else {
    const source = i => Math.round(i * (raster.w - 1) / (size - 1));
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) fitted.set(x, y, raster.get(source(x), source(y)));
  }
  return fitted;
}

export function spriteCanvas(recipe, sizePx) {
  const canvas = toCanvas(spriteRaster(recipe));
  canvas.style.width = canvas.style.height = sizePx + 'px';
  canvas.style.imageRendering = 'pixelated';
  canvas.setAttribute('aria-label', recipe?.species ? 'Avatar 16-bit · ' + recipe.species : 'Pixel art da Kami');
  canvas.setAttribute('role', 'img');
  return canvas;
}
