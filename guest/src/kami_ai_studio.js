// Kami AI Studio v2.0 Ultra · Pixelizer & Estúdio Criativo 16-Bit do KamiHub
// ES Module · JavaScript puro + HTML5 Canvas · ZERO dependências.
// Espelho exato de kami_ai_studio.py (mesmas paletas, mesmo motor de raster, mesmos layouts).
//
//   import * as Kami from './kami_ai_studio.js';
//   const { ok, recipe, warnings } = Kami.validateRecipe(textoDoDeepSeek);
//   const raster = Kami.render(recipe, { backgroundImage: imgDoTMDB });   // valida de novo por segurança
//   const canvas = Kami.toCanvas(raster, 4);                              // nearest-neighbor, sem borrão
//   const blob = await Kami.toPNGBlob(raster, 4);
//
// Nada aqui usa eval/Function; toda receita passa por validateRecipe() antes de desenhar.

// ============================================================ cores
const R = (v) => Math.floor(v + 0.5);
export function hx(s, a = 255) {
  s = String(s).trim().replace(/^#/, '');
  if (s.length === 3) s = s.split('').map((c) => c + c).join('');
  return [parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16), a];
}
const mix = (a, b, t) => [R(a[0] + (b[0] - a[0]) * t), R(a[1] + (b[1] - a[1]) * t), R(a[2] + (b[2] - a[2]) * t), a[3]];
const dk = (c, f = 0.72) => [R(c[0] * f), R(c[1] * f), R(c[2] * f), c[3]];
const withA = (c, a) => [c[0], c[1], c[2], a];
const eq = (a, b) => !!a && !!b && a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3];
function blend(b, c) {
  const t = c[3] / 255;
  return [R(b[0] * (1 - t) + c[0] * t), R(b[1] * (1 - t) + c[1] * t), R(b[2] * (1 - t) + c[2] * t), Math.min(255, R(c[3] + b[3] * (1 - t)))];
}
const K = hx('1a1020'), WHITE = hx('ffffff');
const BAYER = [[0, 2], [3, 1]];
const rnd = (seed, i) => ((i * 9301 + seed * 49297 + 233) % 233280) / 233280;
const RAD = (d) => (d * Math.PI) / 180;
const fmt1 = (v) => v.toFixed(1);

// ============================================================ paletas oficiais
export const PALETTES = {
  contorno: ['#1a1020'],
  natal: ['#0e0e2a', '#1a1a3a', '#2a2a5a', '#3a3a7a', '#e8f0ff', '#fff4dc', '#e8303a', '#a01828', '#ffd23c', '#d08a1c', '#3cc850', '#1e7a34', '#7ae8ff', '#ffffff', '#b0703c', '#6e4020'],
  terror: ['#0e0408', '#1a0a14', '#2a0a10', '#5a1018', '#8a1020', '#a01828', '#e8303a', '#e8dcc0', '#a050e0', '#5a2890', '#ff8c2a', '#ffd23c', '#3a3048', '#6a5a6a'],
  neutro: ['#1a1020', '#3a3048', '#6a5a6a', '#8a8aa0', '#c8c8d8', '#ffffff', '#ff8cc8', '#3c8cff', '#3cc850', '#ffd23c', '#e8303a', '#b0703c', '#5a2c4a', '#7a3a6a', '#7ae8ff', '#ff8c2a'],
};
export const THEMES = {
  natal: { paper: 'fff4dc', band: 'e8303a', accent: '3cc850', ink: '7a1020', text: 'ffffff', dark: '1a1a3a', gold: 'ffd23c', accent2: '3c8cff',
    sky: ['0e0e2a', '1a1a3a', '2a2a5a', '3a3a7a'], ground: 'e8f0ff', silhouette: '14203a', stamp: 'e8303a' },
  terror: { paper: '2a1418', band: '8a1020', accent: 'e8dcc0', ink: 'e8dcc0', text: 'e8dcc0', dark: '0e0408', gold: 'ffd23c', accent2: 'a050e0',
    sky: ['0e0408', '1a0a14', '2a0a10', '5a1018'], ground: '1a0a10', silhouette: '080204', stamp: 'e8303a' },
  neutro: { paper: 'f4f0ff', band: '7a3a6a', accent: 'ff8cc8', ink: '3a1a30', text: 'ffffff', dark: '2a1428', gold: 'ffd23c', accent2: '7ae8ff',
    sky: ['1a1a3a', '2a2a5a', '5a2c4a', '7a3a6a'], ground: '3a1a30', silhouette: '140a14', stamp: 'ff5aa8' },
};
const DEFAULT_SCENES = {
  natal: { celestial: { type: 'lua', x: 0.18, y: 0.22 }, weather: 'neve', intensity: 0.6, silhouettes: ['montanhas', 'floresta', 'cabana'] },
  terror: { celestial: { type: 'lua_sangue', x: 0.72, y: 0.24 }, weather: 'chuva', intensity: 0.5, silhouettes: ['milharal', 'espantalho', 'corvos'] },
  neutro: { celestial: { type: 'lua_crescente', x: 0.8, y: 0.22 }, weather: 'estrelas', intensity: 0.7, silhouettes: ['cidade'] },
};
export function themeOf(rec) {
  const name = THEMES[rec.theme] ? rec.theme : 'neutro';
  const t = { ...THEMES[name] };
  for (const [k, v] of Object.entries(rec.colors || {})) if (v && k in t) t[k] = v;
  const out = { name };
  for (const [k, v] of Object.entries(t)) out[k] = k === 'sky' ? v.map((c) => hx(c)) : hx(v);
  return out;
}

// ============================================================ raster
export class Raster {
  constructor(w, h, fill = null) {
    this.w = w | 0; this.h = h | 0;
    this.p = Array.from({ length: this.h }, () => new Array(this.w).fill(fill));
  }
  set(x, y, c) { x = Math.floor(x); y = Math.floor(y); if (x >= 0 && x < this.w && y >= 0 && y < this.h) this.p[y][x] = c; }
  get(x, y) { x = Math.floor(x); y = Math.floor(y); return x >= 0 && x < this.w && y >= 0 && y < this.h ? this.p[y][x] : null; }
  copy() { const n = new Raster(this.w, this.h); n.p = this.p.map((r) => r.slice()); return n; }
  paste(o, dx = 0, dy = 0) {
    dx = Math.floor(dx); dy = Math.floor(dy);
    for (let y = 0; y < o.h; y++) for (let x = 0; x < o.w; x++) {
      let c = o.p[y][x];
      if (!c || c[3] === 0) continue;
      if (c[3] < 255) { const b = this.get(x + dx, y + dy); if (b) c = blend(b, c); }
      this.set(x + dx, y + dy, c);
    }
  }
  rect(x, y, w, h, c) {
    const x0 = Math.floor(x), y0 = Math.floor(y);
    for (let j = y0; j < y0 + Math.floor(h); j++) for (let i = x0; i < x0 + Math.floor(w); i++) this.set(i, j, c);
  }
  frame(x, y, w, h, c, t = 1) { this.rect(x, y, w, t, c); this.rect(x, y + h - t, w, t, c); this.rect(x, y, t, h, c); this.rect(x + w - t, y, t, h, c); }
  ell(cx, cy, rx, ry, c) {
    for (let y = Math.floor(cy - ry) - 1; y < Math.floor(cy + ry) + 2; y++)
      for (let x = Math.floor(cx - rx) - 1; x < Math.floor(cx + rx) + 2; x++)
        if (((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2 <= 1) this.set(x, y, c);
  }
  line(x0, y0, x1, y1, c, t = 1) {
    const n = Math.floor(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))) || 1;
    for (let i = 0; i <= n; i++) this.rect(R(x0 + ((x1 - x0) * i) / n), R(y0 + ((y1 - y0) * i) / n), t, t, c);
  }
  tri(cx, top, h, c, slope = 0.6) {
    for (let i = 0; i < Math.floor(h); i++) { const half = i * slope; this.rect(R(cx - half), top + i, R(2 * half) + 1, 1, c); }
  }
  poly(pts, c) {
    const ys = pts.map((p) => p[1]), xs = pts.map((p) => p[0]);
    for (let y = Math.floor(Math.min(...ys)); y <= Math.floor(Math.max(...ys)); y++)
      for (let x = Math.floor(Math.min(...xs)); x <= Math.floor(Math.max(...xs)); x++) if (pip(x + 0.5, y + 0.5, pts)) this.set(x, y, c);
  }
  grad(cols, y0, y1, x0 = 0, x1 = null) {
    x1 = x1 == null ? this.w : x1; const n = cols.length - 1;
    if (n <= 0) { this.rect(x0, y0, x1 - x0, y1 - y0, cols[0]); return; }
    for (let y = Math.floor(y0); y < Math.floor(y1); y++) {
      const t = ((y - y0) / Math.max(1, y1 - y0 - 1)) * n, i = Math.min(Math.floor(t), n - 1), f = t - i;
      for (let x = Math.floor(x0); x < Math.floor(x1); x++) this.set(x, y, f > (BAYER[y % 2][x % 2] + 0.5) / 4 ? cols[i + 1] : cols[i]);
    }
  }
}
function pip(x, y, pts) {
  let ins = false; const n = pts.length;
  for (let i = 0; i < n; i++) {
    const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % n];
    if ((y1 > y) !== (y2 > y) && x < ((x2 - x1) * (y - y1)) / (y2 - y1) + x1) ins = !ins;
  }
  return ins;
}
const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
export function outline(r, col = K) {
  const o = r.copy();
  for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++)
    if (!r.p[y][x] && N4.some(([dx, dy]) => r.get(x + dx, y + dy))) o.p[y][x] = col;
  return o;
}
export function bevel(r) {
  const o = r.copy();
  for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) {
    const c = r.p[y][x]; if (!c) continue;
    if (!r.get(x, y - 1)) o.p[y][x] = mix(c, WHITE, 0.4); else if (!r.get(x, y + 1)) o.p[y][x] = dk(c);
  }
  return o;
}
function rim(r, col) {
  const o = r.copy();
  for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) if (r.p[y][x] && !r.get(x, y - 1)) o.p[y][x] = col;
  return o;
}
function pad(r, n = 1) { const o = new Raster(r.w + 2 * n, r.h + 2 * n); o.paste(r, n, n); return o; }
function carve(r, cx, cy, rad) {
  for (let y = Math.floor(cy - rad) - 1; y < Math.floor(cy + rad) + 2; y++)
    for (let x = Math.floor(cx - rad) - 1; x < Math.floor(cx + rad) + 2; x++)
      if (x >= 0 && x < r.w && y >= 0 && y < r.h && (x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= rad * rad) r.p[y][x] = null;
}
export function rotate(r, deg) {
  if (!deg) return r.copy();
  const a = RAD(deg), c = Math.cos(a), s = Math.sin(a);
  const nw = Math.ceil(Math.abs(r.w * c) + Math.abs(r.h * s)), nh = Math.ceil(Math.abs(r.w * s) + Math.abs(r.h * c));
  const o = new Raster(nw, nh);
  for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) {
    const dx = x + 0.5 - nw / 2, dy = y + 0.5 - nh / 2;
    const sx = Math.floor(c * dx + s * dy + r.w / 2), sy = Math.floor(-s * dx + c * dy + r.h / 2);
    if (sx >= 0 && sx < r.w && sy >= 0 && sy < r.h) o.p[y][x] = r.p[sy][sx];
  }
  return o;
}
function darkenRows(r, y0, y1, col, t) {
  for (let y = Math.max(0, Math.floor(y0)); y < Math.min(r.h, Math.floor(y1)); y++)
    for (let x = 0; x < r.w; x++) { const c = r.p[y][x]; if (c) r.p[y][x] = mix(c, col, t); }
}
export function scaleUp(r, n) {
  const o = new Raster(r.w * n, r.h * n);
  for (let y = 0; y < o.h; y++) for (let x = 0; x < o.w; x++) o.p[y][x] = r.p[Math.floor(y / n)][Math.floor(x / n)];
  return o;
}

// ============================================================ fonte bitmap 3x5 com acentos PT-BR
const GLYPH = {
  A: '010101111101101', B: '110101110101110', C: '111100100100111', D: '110101101101110', E: '111100110100111', F: '111100110100100',
  G: '111100101101111', H: '101101111101101', I: '111010010010111', J: '001001001101111', K: '101101110101101', L: '100100100100111',
  M: '101111111101101', N: '110101101101101', O: '010101101101010', P: '111101111100100', Q: '111101101111001', R: '110101110101101',
  S: '111100111001111', T: '111010010010010', U: '101101101101111', V: '101101101101010', W: '101101101111101', X: '101101010101101',
  Y: '101101010010010', Z: '111001010100111',
  0: '111101101101111', 1: '010110010010111', 2: '111001111100111', 3: '111001111001111', 4: '101101111001001', 5: '111100111001111',
  6: '111100111101111', 7: '111001010010010', 8: '111101111101111', 9: '111101111001111',
  ' ': '000000000000000', '.': '000000000000010', ',': '000000000010100', ':': '000010000010000', ';': '000010000010100', '!': '010010010000010',
  '?': '111001010000010', '-': '000000111000000', '+': '000010111010000', '/': '001001010100100', "'": '010010000000000', '"': '101101000000000',
  '(': '010100100100010', ')': '010001001001010', '#': '101111101111101', '&': '010101010101011', '%': '101001010100101', '*': '000101010101000',
  '=': '000111000111000', _: '000000000000111', '<': '001010100010001', '>': '100010001010100', '·': '000000010000000', '@': '111101111100111',
};
const ACC = { acute: '001010', grave: '100010', circ: '010101', tilde: '011110', trema: '101000' };
const DECOMP = { 'Á': ['A', 'acute'], 'À': ['A', 'grave'], 'Â': ['A', 'circ'], 'Ã': ['A', 'tilde'], 'Ä': ['A', 'trema'], 'É': ['E', 'acute'], 'È': ['E', 'grave'],
  'Ê': ['E', 'circ'], 'Í': ['I', 'acute'], 'Ó': ['O', 'acute'], 'Ô': ['O', 'circ'], 'Õ': ['O', 'tilde'], 'Ö': ['O', 'trema'], 'Ú': ['U', 'acute'],
  'Ü': ['U', 'trema'], 'Ç': ['C', 'ced'], 'Ñ': ['N', 'tilde'] };
const SMART = { '“': '"', '”': '"', '‘': "'", '’': "'", '–': '-', '—': '-', '…': '...', '•': '·', '★': '*', '\n': ' ', '\t': ' ', '\r': ' ' };
export function cleanText(s, maxlen = 60) {
  s = String(s);
  for (const [a, b] of Object.entries(SMART)) s = s.split(a).join(b);
  s = s.toUpperCase();
  s = [...s].filter((ch) => ch in GLYPH || ch in DECOMP).join('');
  return s.replace(/ +/g, ' ').trim().slice(0, maxlen);
}
export function text(r, x, y, s, c, sc = 1) {
  [...s].forEach((ch, k) => {
    const [base, acc] = DECOMP[ch] || [ch, null];
    const bits = GLYPH[base]; if (!bits) return;
    const ox = x + k * 4 * sc;
    for (let i = 0; i < 15; i++) if (bits[i] === '1') r.rect(ox + (i % 3) * sc, y + (2 + Math.floor(i / 3)) * sc, sc, sc, c);
    if (acc === 'ced') r.rect(ox + sc, y + 7 * sc, sc, sc, c);
    else if (acc) for (let i = 0; i < 6; i++) if (ACC[acc][i] === '1') r.rect(ox + (i % 3) * sc, y + Math.floor(i / 3) * sc, sc, sc, c);
  });
}
export const textW = (s, sc = 1) => Math.max(0, [...s].length * 4 - 1) * sc;
function textS(r, x, y, s, c, sc = 1, sh = K) { text(r, x + sc, y + sc, s, sh, sc); text(r, x, y, s, c, sc); }
function textC(r, cx, y, s, c, sc = 1, shadow = false) { const x = R(cx - textW(s, sc) / 2); (shadow ? textS : text)(r, x, y, s, c, sc); }
export function wrap(s, maxc, maxlines = 3) {
  const words = s.split(' '); let lines = [], cur = '';
  for (let w of words) {
    while (w.length > maxc) { if (cur) { lines.push(cur); cur = ''; } lines.push(w.slice(0, maxc)); w = w.slice(maxc); }
    if (!cur) cur = w; else if (cur.length + 1 + w.length <= maxc) cur += ' ' + w; else { lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  if (lines.length > maxlines) {
    lines = lines.slice(0, maxlines); const last = lines[lines.length - 1];
    lines[lines.length - 1] = last.length > maxc - 2 ? last.slice(0, maxc - 2) + '..' : last + '..';
  }
  return lines;
}

// ============================================================ estrelas de nota
const STAR = ['0001000', '0011100', '1111111', '0111110', '0011100', '0110110', '0100010'];
function drawStar(r, x, y, fill, gold, empty) {
  let t = new Raster(9, 9);
  STAR.forEach((row, j) => [...row].forEach((b, i) => {
    if (b === '1') { const full = fill >= 1 || (fill >= 0.5 && i <= 3); t.set(i + 1, j + 1, full ? gold : empty); }
  }));
  t = outline(t); if (fill >= 0.5) t.set(3, 3, mix(gold, WHITE, 0.6));
  r.paste(t, x - 1, y - 1);
}
function drawRating(r, x, y, rating, gold = hx('ffd23c'), empty = hx('4a3a48')) {
  for (let i = 0; i < 5; i++) { const v = Math.max(0, Math.min(1, rating - i)); drawStar(r, x + i * 8, y, v >= 1 ? 1 : v >= 0.5 ? 0.5 : 0, gold, empty); }
}

// ============================================================ cenas procedurais
export const SILHOUETTES = ['montanhas', 'floresta', 'cidade', 'castelo', 'estrada', 'milharal', 'espantalho', 'olhos', 'cabana', 'nave', 'corvos', 'lapides', 'arvore_morta'];
export const CELESTIALS = ['lua', 'lua_sangue', 'lua_crescente', 'sol', 'nenhum'];
export const WEATHERS = ['estrelas', 'neve', 'chuva', 'cinzas', 'vaga_lumes', 'nenhum'];
function renderSceneV1(scnIn, w, h, th) {
  const base = DEFAULT_SCENES[th.name];
  const scn = { ...base };
  for (const [k, v] of Object.entries(scnIn || {})) if (v != null && v !== '' && !(Array.isArray(v) && !v.length)) scn[k] = v;
  const seed = parseInt(scn.seed || 7, 10) || 7;
  const r = new Raster(w, h);
  const sky = scn.sky && scn.sky.length ? scn.sky.map((c) => hx(c)) : th.sky;
  const hz = R(h * (parseFloat(scn.horizon) || 0.72));
  const ground = scn.ground ? hx(scn.ground) : th.ground;
  const sc = scn.silhouetteColor ? hx(scn.silhouetteColor) : th.silhouette;
  r.grad(sky, 0, hz);
  r.grad([ground, dk(ground, 0.55)], hz, h);
  const inten = scn.intensity != null ? parseFloat(scn.intensity) : 0.5;
  const weather = scn.weather || 'nenhum';
  if (weather === 'estrelas' || weather === 'neve' || th.name !== 'terror') {
    const n = R(((w * hz) / 90) * (weather === 'estrelas' ? inten * 2 : 0.6));
    const cols = [WHITE, th.gold, hx('7ae8ff')];
    for (let k = 0; k < n; k++) {
      const x = (k * 41 + 7 + seed) % w, y = (k * 29 + 3 + seed * 3) % Math.max(1, hz - 2);
      r.set(x, y, cols[k % 3]);
      if (k % 6 === 0) for (const [dx, dy] of N4) r.set(x + dx, y + dy, mix(cols[k % 3], sky[0], 0.5));
    }
  }
  const cel = scn.celestial || {};
  const ctype = cel.type || 'nenhum';
  const cx = R((cel.x != null ? +cel.x : 0.75) * w), cy = R((cel.y != null ? +cel.y : 0.25) * h);
  const rad = (parseInt(cel.size, 10) || 0) || Math.max(3, R(h * 0.11));
  if (['lua', 'lua_sangue', 'lua_crescente', 'sol'].includes(ctype)) {
    const pal = { lua: ['fff0b0', 'e8d890'], lua_crescente: ['fff0b0', 'e8d890'], lua_sangue: ['e8303a', 'a01828'], sol: ['ffd23c', 'ff8c2a'] }[ctype];
    const col = hx(pal[0]), crat = hx(pal[1]);
    for (let rr = rad + 1; rr < rad + 4; rr++) for (let a = 0; a < 360; a += 6) {
      const x = R(cx + rr * Math.cos(RAD(a))), y = R(cy + rr * Math.sin(RAD(a)));
      const b = r.get(x, y); if (b && (x + y) % 2 === 0) r.set(x, y, mix(b, col, 0.3));
    }
    let M = new Raster(w, h); M.ell(cx + 0.5, cy + 0.5, rad, rad, col);
    if (ctype === 'sol') for (let a = 0; a < 360; a += 45)
      M.line(R(cx + (rad + 2) * Math.cos(RAD(a))), R(cy + (rad + 2) * Math.sin(RAD(a))), R(cx + (rad + 4) * Math.cos(RAD(a))), R(cy + (rad + 4) * Math.sin(RAD(a))), col);
    M = bevel(M);
    if (ctype !== 'sol') {
      M.ell(cx - rad * 0.3, cy - rad * 0.25, Math.max(1, rad * 0.22), Math.max(1, rad * 0.22), crat);
      M.ell(cx + rad * 0.35, cy + rad * 0.3, Math.max(1, rad * 0.16), Math.max(1, rad * 0.16), crat);
    }
    if (ctype === 'lua_crescente') carve(M, cx + rad * 0.55 + 0.5, cy - rad * 0.3 + 0.5, rad * 0.9);
    r.paste(outline(M));
  }
  const sils = scn.silhouettes || [];
  const lights = [];
  const road = th.name === 'terror' ? hx('3a3038') : mix(ground, hx('5a5a6a'), 0.6);
  if (sils.includes('montanhas')) {
    const pts = [[0, hz + 1], [0, hz - h * 0.06]];
    for (let k = 0; k < 8; k++) { const x = (k * w) / 6 - w / 12; pts.push([x, hz - h * (0.1 + 0.16 * rnd(seed, k))]); pts.push([x + w / 12, hz - h * 0.05]); }
    pts.push([w, hz - h * 0.05], [w, hz + 1]);
    const mc = mix(sc, sky[sky.length - 1], 0.5); r.poly(pts, mc);
    if (th.name === 'natal') for (let x = 0; x < w; x++) for (let y = 0; y < hz; y++)
      if (eq(r.get(x, y), mc) && !eq(r.get(x, y - 1), mc)) { r.set(x, y, WHITE); r.set(x, y + 1, mix(WHITE, mc, 0.4)); }
  }
  if (sils.includes('estrada')) for (let y = hz; y < h; y++) {
    const t = (y - hz) / Math.max(1, h - hz), half = 1 + t * w * 0.3;
    r.rect(R(w / 2 - half), y, R(2 * half), 1, road);
    r.set(R(w / 2 - half), y, mix(road, WHITE, 0.25)); r.set(R(w / 2 + half) - 1, y, mix(road, WHITE, 0.25));
    const seg = Math.max(1, Math.floor(2 + t * 4));
    if (Math.floor((y - hz) / seg) % 2 === 0) r.rect(R(w / 2 - t * 1.5), y, Math.max(1, R(t * 3)), 1, mix(th.gold, road, 0.35));
  }
  const L = new Raster(w, h);
  for (const s of sils) {
    if (s === 'floresta') {
      const n = Math.max(3, Math.floor(w / 11));
      for (let i = 0; i < n; i++) {
        const x = ((i + 0.5) * w) / n + (rnd(seed, i) - 0.5) * 6, ht = h * (0.14 + 0.14 * rnd(seed, i + 10));
        L.tri(x, hz - ht, ht, sc, 0.45); L.rect(R(x) - 1, hz - 2, 2, 3, sc);
        if (th.name === 'natal') lights.push([R(x), R(hz - ht), WHITE]);
      }
    } else if (s === 'cidade') {
      let x = 0, i = 0;
      while (x < w) {
        const bw = 7 + Math.floor(rnd(seed, i) * 10), bh = h * (0.12 + 0.3 * rnd(seed, i + 20));
        L.rect(x, R(hz - bh), bw, R(bh) + 1, sc);
        for (let wy = R(hz - bh) + 3; wy < hz - 2; wy += 3) for (let wx = x + 2; wx < x + bw - 2; wx += 3)
          if (rnd(seed, wx * 7 + wy) > 0.55) lights.push([wx, wy, (wx + wy) % 3 ? th.gold : hx('7ae8ff')]);
        x += bw + 1; i++;
      }
    } else if (s === 'castelo') {
      const cx2 = R(w * 0.6), bw = R(w * 0.28), bh = R(h * 0.2), hb = Math.floor(bw / 2), q = Math.floor(bw / 4);
      L.rect(cx2 - hb, hz - bh, bw, bh + 1, sc);
      for (let k = cx2 - hb; k < cx2 + hb; k += 4) L.rect(k, hz - bh - 2, 2, 2, sc);
      const tH = R(bh * 1.6);
      for (const tx of [cx2 - hb - 3, cx2 + hb - 3]) { L.rect(tx, hz - tH, 6, tH + 1, sc); L.tri(tx + 3, hz - tH - 7, 7, sc, 0.5); }
      L.rect(cx2 - 3, hz - bh * 2, 6, bh, sc); L.tri(cx2, hz - bh * 2 - 8, 8, sc, 0.5);
      for (const [lx, ly] of [[cx2, hz - R(bh * 1.6)], [cx2 - q, hz - R(bh * 0.5)], [cx2 + q, hz - R(bh * 0.5)]]) lights.push([lx, ly, th.gold], [lx, ly + 1, th.gold]);
    } else if (s === 'milharal') {
      const corn = mix(sc, hx('3a4a10'), 0.45);
      for (const [base, f] of [[h - 1, 1.0], [R(hz + (h - hz) * 0.45), 0.6]]) for (let x = 0; x < w; x += 3) {
        const ht = R((6 + Math.floor(rnd(seed, x + base) * 7)) * f);
        L.rect(x, base - ht, 1, ht + 1, corn); L.set(x - 1, base - ht + 3, corn); L.set(x + 1, base - ht + 5, corn);
        lights.push([x, base - ht - 1, mix(corn, th.gold, 0.45)]);
      }
    } else if (s === 'espantalho') {
      const x0 = R(w * 0.74), base = hz + R((h - hz) * 0.3), ph = R(h * 0.42);
      L.rect(x0, base - ph, 1, ph, sc); L.rect(x0 - 9, base - ph + 8, 19, 2, sc); L.rect(x0 - 4, base - ph + 7, 9, 10, sc);
      for (const k of [-9, -7, 8, 10]) L.set(x0 + k, base - ph + 10, sc);
      L.ell(x0 + 0.5, base - ph + 4, 3.5, 3.5, sc); L.rect(x0 - 5, base - ph + 1, 11, 1, sc); L.rect(x0 - 2, base - ph - 3, 5, 4, sc);
      const ec = th.name === 'terror' ? hx('e8303a') : th.gold;
      lights.push([x0 - 1, base - ph + 4, ec], [x0 + 2, base - ph + 4, ec]);
    } else if (s === 'olhos') {
      for (let k = 0; k < 3; k++) {
        const x = R(w * (0.15 + 0.7 * rnd(seed, k + 40))), y = R(hz - 2 + (h - hz) * 0.6 * rnd(seed, k + 50));
        const col = k % 2 === 0 ? hx('e8303a') : th.gold;
        for (let gx = x - 1; gx < x + 4; gx++) for (let gy = y - 1; gy < y + 2; gy++) if ((gx + gy) % 2 === 0) lights.push([gx, gy, dk(col, 0.4)]);
        lights.push([x, y, col], [x + 2, y, col]);
      }
    } else if (s === 'cabana') {
      const cx2 = R(w * 0.3), base = hz + 2;
      L.rect(cx2 - 9, base - 10, 18, 10, sc); L.tri(cx2, base - 18, 9, sc, 1.1); L.rect(cx2 + 4, base - 19, 3, 5, sc);
      for (const [lx, ly] of [[cx2 - 5, base - 7], [cx2 - 4, base - 7], [cx2 - 5, base - 6], [cx2 - 4, base - 6]]) lights.push([lx, ly, th.gold]);
      lights.push([cx2 + 3, base - 4, mix(th.gold, sc, 0.5)]);
    } else if (s === 'corvos') {
      for (let k = 0; k < 4; k++) {
        const x = R((cel.x != null ? +cel.x : 0.5) * w + (rnd(seed, k + 60) - 0.5) * w * 0.35);
        const y = R((cel.y != null ? +cel.y : 0.25) * h + (rnd(seed, k + 70) - 0.5) * h * 0.3);
        for (const [dx, dy] of [[-2, -1], [-1, 0], [0, 0], [1, 0], [2, -1]]) L.set(x + dx, y + dy, sc);
      }
    } else if (s === 'lapides') {
      const stone = mix(sc, hx('6a6a7a'), 0.5);
      for (let k = 0; k < 4; k++) {
        const x = R(w * (0.08 + 0.23 * k + 0.05 * rnd(seed, k + 80))), base = h - 2 - R(rnd(seed, k + 90) * 3);
        L.rect(x, base - 7, 6, 8, stone); L.ell(x + 3, base - 7, 3, 2.5, stone);
      }
    } else if (s === 'arvore_morta') {
      const x0 = R(w * 0.14), base = hz + 3;
      L.line(x0, base, x0, base - h * 0.35, sc, 2);
      L.line(x0, base - h * 0.22, x0 - 8, base - h * 0.32, sc); L.line(x0 + 1, base - h * 0.27, x0 + 9, base - h * 0.38, sc);
      L.line(x0, base - h * 0.33, x0 - 5, base - h * 0.42, sc);
    }
  }
  r.paste(outline(rim(L, mix(sc, sky[sky.length - 1], 0.6))));
  if (sils.includes('nave')) {
    const nx = R(w * 0.68), ny = R(h * 0.22);
    for (let y = ny + 3; y < hz + 4; y++) {
      const half = 2 + (y - ny) * 0.35;
      for (let x = R(nx - half); x <= R(nx + half); x++) { const b = r.get(x, y); if (b && (x + y) % 2 === 0) r.set(x, y, mix(b, hx('7ae8ff'), 0.35)); }
    }
    const S = new Raster(w, h); S.ell(nx + 0.5, ny + 1, 10, 3, hx('8a8aa0')); S.ell(nx + 0.5, ny - 1.5, 4.5, 3, hx('7ae8ff'));
    r.paste(outline(bevel(S)));
    lights.push([nx - 6, ny + 1, th.gold], [nx, ny + 2, hx('e8303a')], [nx + 6, ny + 1, hx('3cc850')]);
  }
  for (const [x, y, c] of lights) r.set(x, y, c);
  if (weather === 'neve') {
    for (let k = 0; k < R(((w * h) / 60) * inten); k++) {
      const x = (k * 37 + seed * 11) % w, y = (k * 53 + seed * 7) % h; r.set(x, y, WHITE);
      if (k % 5 === 0) for (const [dx, dy] of N4) r.set(x + dx, y + dy, hx('c8f0ff'));
    }
  } else if (weather === 'chuva') {
    const rc = mix(sky[sky.length - 1], hx('c8c8ff'), 0.6);
    for (let k = 0; k < R(((w * h) / 90) * inten); k++) {
      const x = (k * 37 + seed * 11) % w, y = (k * 53 + seed * 7) % h;
      for (let i = 0; i < 3; i++) r.set(x - i, y + i * 2, rc);
    }
  } else if (weather === 'cinzas') {
    for (let k = 0; k < R(((w * h) / 120) * inten) + 4; k++) {
      const x = (k * 37 + seed * 11) % w, y = (k * 53 + seed * 7) % h; r.set(x, y, k % 3 === 0 ? hx('ff8c2a') : hx('6a5a6a'));
    }
  } else if (weather === 'vaga_lumes') {
    for (let k = 0; k < R(((w * h) / 400) * inten) + 3; k++) {
      const x = (k * 37 + seed * 11) % w, y = hz - 6 + ((k * 53 + seed * 7) % Math.max(1, h - hz + 4));
      for (const [dx, dy] of N4) { const b = r.get(x + dx, y + dy); if (b) r.set(x + dx, y + dy, mix(b, hx('c8ff60'), 0.4)); }
      r.set(x, y, hx('e8ff90'));
    }
  }
  return r;
}

// ============================================================ pixelizer 16-bit
const REVEAL = { 1: 0.075, 2: 0.15, 3: 0.3, 4: 0.6, 5: 1.0 };
function buildPalette(opts, th) {
  let cols = [];
  if (opts.mergeTheme !== false || !(opts.palette && opts.palette.length)) cols = cols.concat(PALETTES[PALETTES[th.name] ? th.name : 'neutro']);
  cols = cols.concat(opts.palette || [], PALETTES.contorno);
  const seen = new Set(), out = [];
  for (let c of cols) { c = c.toLowerCase(); if (!seen.has(c)) { seen.add(c); out.push(hx(c)); } }
  return out;
}
function nearest(c, pal) {
  let best = pal[0], bd = Infinity;
  for (const p of pal) { const d = (c[0] - p[0]) ** 2 * 2 + (c[1] - p[1]) ** 2 * 4 + (c[2] - p[2]) ** 2 * 3; if (d < bd) { bd = d; best = p; } }
  return best;
}
/** Converte HTMLImageElement / Canvas / ImageBitmap / ImageData / Raster em Raster RGBA (lado máximo 640 para análise). */
export function rasterFromImage(img, maxSide = 640) {
  if (img instanceof Raster) return img;
  let data, w, h;
  if (typeof ImageData !== 'undefined' && img instanceof ImageData) { data = img.data; w = img.width; h = img.height; }
  else {
    const iw = img.naturalWidth || img.videoWidth || img.width, ih = img.naturalHeight || img.videoHeight || img.height;
    const s = Math.min(1, maxSide / Math.max(iw, ih)); w = Math.max(1, Math.round(iw * s)); h = Math.max(1, Math.round(ih * s));
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    const ctx = cv.getContext('2d', { willReadFrequently: true }); ctx.imageSmoothingEnabled = true; ctx.drawImage(img, 0, 0, w, h);
    data = ctx.getImageData(0, 0, w, h).data;
  }
  const r = new Raster(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const o = (y * w + x) * 4; if (data[o + 3] > 0) r.p[y][x] = [data[o], data[o + 1], data[o + 2], data[o + 3]];
  }
  return r;
}
/** Pixelizer 16-Bit KamiHub. opts: width, height, theme, palette[], mergeTheme, dither, ditherStrength, darken, tint, tintStrength, revealLevel(1..5), sampling('nearest'|'average'). */
function pixelizeImageV1(img, opts = {}, th = null) {
  const src = rasterFromImage(img);
  th = th || themeOf(opts);
  const W = parseInt(opts.width || 160, 10), H = parseInt(opts.height || 90, 10);
  const lvl = parseInt(opts.revealLevel || opts.revelar || 5, 10) || 5, f = REVEAL[lvl] || 1;
  const gw = Math.max(2, R(W * f)), gh = Math.max(2, R(H * f));
  const pal = buildPalette(opts, th);
  const sa = src.w / src.h, ta = W / H;
  let cw, ch, ox, oy;
  if (sa > ta) { cw = src.h * ta; ch = src.h; ox = (src.w - cw) / 2; oy = 0; } else { cw = src.w; ch = src.w / ta; ox = 0; oy = (src.h - ch) / 2; }
  const avg = opts.sampling === 'average';
  const dither = opts.dither !== false, ds = opts.ditherStrength != null ? +opts.ditherStrength : 32;
  const dark = +opts.darken || 0, tint = opts.tint ? hx(opts.tint) : null, ts = +opts.tintStrength || 0;
  const g = new Raster(gw, gh);
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
    let c;
    if (avg) {
      const acc = [0, 0, 0]; let n = 0;
      for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) {
        const s = src.get(ox + ((x + (i + 0.5) / 3) * cw) / gw, oy + ((y + (j + 0.5) / 3) * ch) / gh);
        if (s) { acc[0] += s[0]; acc[1] += s[1]; acc[2] += s[2]; n++; }
      }
      c = [acc[0] / Math.max(1, n), acc[1] / Math.max(1, n), acc[2] / Math.max(1, n), 255];
    } else c = src.get(ox + ((x + 0.5) * cw) / gw, oy + ((y + 0.5) * ch) / gh) || K;
    c = [c[0] * (1 - dark), c[1] * (1 - dark), c[2] * (1 - dark), 255];
    if (tint) c = [c[0] + (tint[0] - c[0]) * ts, c[1] + (tint[1] - c[1]) * ts, c[2] + (tint[2] - c[2]) * ts, 255];
    if (dither) { const b = ((BAYER[y % 2][x % 2] + 0.5) / 4 - 0.5) * ds; c = [c[0] + b, c[1] + b, c[2] + b, 255]; }
    g.p[y][x] = nearest(c, pal);
  }
  if (gw === W && gh === H) return g;
  const o = new Raster(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) o.p[y][x] = g.p[Math.floor((y * gh) / H)][Math.floor((x * gw) / W)];
  return o;
}
function toHex(c) { return '#' + c.slice(0, 3).map((v) => v.toString(16).padStart(2, '0')).join(''); }
function background(rec, assets, w, h, th, darkImg = 0.3) {
  const img = (assets || {}).backgroundImage;
  if ((rec.background === 'image' || rec.background === 'imagem') && img)
    return pixelizeImage(img, { width: w, height: h, theme: th.name, darken: darkImg, tint: toHex(th.dark), tintStrength: 0.25, sampling: 'average', ditherStrength: 28 }, th);
  return renderScene(rec.proceduralScene, w, h, th);
}

// ============================================================ carimbo
function renderStampV1(rec) {
  const th = themeOf(rec);
  const col = rec.color ? hx(rec.color) : th.stamp;
  const sc = parseInt(rec.scale || 1, 10) || 1;
  const s = cleanText(rec.text || 'KAMIHUB', 28) || 'KAMIHUB';
  const lines = wrap(s, 14, 2);
  const tw = Math.max(...lines.map((l) => textW(l, sc))), padd = 5 + sc;
  const w = tw + 2 * padd + 8, h = lines.length * 9 * sc + 2 * padd - sc;
  const r = new Raster(w, h);
  r.frame(0, 0, w, h, col, 2);
  for (let i = 3; i < w - 3; i++) if (Math.floor(i / 2) % 2 === 0) { r.set(i, 3, col); r.set(i, h - 4, col); }
  for (let j = 3; j < h - 3; j++) if (Math.floor(j / 2) % 2 === 0) { r.set(3, j, col); r.set(w - 4, j, col); }
  lines.forEach((l, k) => textC(r, w / 2, padd - sc + k * 9 * sc, l, col, sc));
  for (const [sx, sy] of [[6, Math.floor(h / 2)], [w - 7, Math.floor(h / 2)]]) { r.set(sx, sy, col); r.set(sx - 1, sy, col); r.set(sx + 1, sy, col); r.set(sx, sy - 1, col); r.set(sx, sy + 1, col); }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (r.p[y][x]) {
    if ((x * 73 + y * 151 + x * y) % 11 === 0) r.p[y][x] = null; else if ((x * 31 + y * 17) % 7 === 0) r.p[y][x] = withA(col, 170);
  }
  return rotate(r, rec.angle != null ? +rec.angle : -8);
}

// ============================================================ ingresso
function renderTicketV1(rec, assets = null) {
  const th = themeOf(rec), W = 192, H = 96, SX = 144;
  const r = new Raster(W, H); r.rect(0, 0, W, H, th.paper);
  const art = background(rec, assets, 136, 84, th);
  darkenRows(art, 50, 84, th.dark, 0.45);
  r.paste(art, 6, 6); r.frame(6, 6, 136, 84, K);
  for (let x = 4; x < W - 4; x++) for (const y of [4, H - 5]) r.set(x, y, th.band);
  for (let y = 4; y < H - 4; y++) for (const x of [4, W - 5]) r.set(x, y, th.band);
  for (let y = 6; y < H - 6; y += 3) { r.set(SX, y, th.ink); r.set(SX, y + 1, th.ink); }
  let y = 10;
  for (const l of wrap(rec.title || 'SESSÃO KAMIHUB', 16, 2)) { textS(r, 10, y, l, th.name !== 'natal' ? th.text : WHITE, 2); y += 18; }
  for (const l of wrap(rec.subtitle || '', 32, 2)) { textS(r, 10, y, l, th.gold, 1); y += 9; }
  if (rec.duration) textS(r, 10, 69, 'DURAÇÃO ' + rec.duration, th.text, 1);
  const parts = rec.participants || [];
  if (parts.length) textS(r, 10, 79, wrap('COM ' + parts.join(' + '), 32, 1)[0], WHITE, 1);
  const num = th.name !== 'terror' ? th.band : th.accent;
  textC(r, 166.5, 8, 'ADMITE', th.ink);
  textC(r, 166.5, 14, String(parseInt(rec.admit || 2, 10)), num, 3);
  let yy = 40;
  for (const l of wrap(rec.date || '', 10, 2)) { textC(r, 166.5, yy, l, th.ink); yy += 9; }
  const rating = +rec.rating || 0;
  if (rating > 0) {
    textC(r, 166.5, 58, 'NOTA', th.ink);
    drawRating(r, 147, 67, rating, th.gold, mix(th.paper, K, 0.5));
    textC(r, 166.5, 77, fmt1(rating) + '/5', num);
  }
  const st = rec.stamp || {};
  if (st.text) { const s = renderStamp({ ...st, theme: th.name, color: st.color || null, scale: 1 }); r.paste(s, 141 - s.w, 89 - s.h); }
  for (let yy2 = 5; yy2 < H - 3; yy2 += 6) { carve(r, 0, yy2 + 0.5, 2.3); carve(r, W, yy2 + 0.5, 2.3); }
  carve(r, SX + 0.5, 0, 4.5); carve(r, SX + 0.5, H, 4.5);
  return outline(pad(r));
}

// ============================================================ cartão postal
function renderPostcardV1(rec, assets = null) {
  const th = themeOf(rec), W = 192, H = 128;
  const r = new Raster(W, H); r.rect(0, 0, W, H, th.paper);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (x < 4 || y < 4 || x >= W - 4 || y >= H - 4) {
    const m = Math.floor((x + y) / 4) % 3; r.p[y][x] = m === 0 ? th.band : m === 1 ? th.accent2 : th.paper;
  }
  const art = background(rec, assets, 96, 112, th);
  darkenRows(art, 0, 38, th.dark, 0.45);
  r.paste(art, 8, 8); r.frame(7, 7, 98, 114, K);
  let y = 11;
  for (const l of wrap(rec.title || 'KAMIHUB', 11, 3)) { textS(r, 12, y, l, WHITE, 2); y += 18; }
  const pm = withA(th.ink, 170);
  for (let a = 0; a < 360; a += 4) for (const rr of [11, 9]) {
    const x = R(146 + rr * Math.cos(RAD(a))), yy = R(26 + rr * Math.sin(RAD(a))); if (x < 154) r.set(x, yy, pm);
  }
  for (let k = 0; k < 3; k++) for (let x = 112; x < 152; x++) r.set(x, 40 + k * 4 + R(1.5 * Math.sin(x / 3)), pm);
  const sel = new Raster(28, 34); sel.rect(0, 0, 28, 34, th.name !== 'terror' ? hx('fffbf0') : hx('e8dcc0'));
  for (let i = 1; i < 34; i += 3) { carve(sel, 0, i + 0.5, 1.2); carve(sel, 28, i + 0.5, 1.2); }
  for (let i = 1; i < 28; i += 3) { carve(sel, i + 0.5, 0, 1.2); carve(sel, i + 0.5, 34, 1.2); }
  sel.paste(renderScene(rec.proceduralScene, 22, 22, th), 3, 3); sel.frame(3, 3, 22, 22, K);
  textC(sel, 14, 24, 'KH', th.band, 1);
  r.paste(outline(sel), 156, 9);
  y = 56;
  for (const l of wrap(rec.subtitle || '', 18, 3)) { text(r, 112, y, l, th.ink); y += 10; }
  for (const yy of [64, 74, 84]) for (let x = 112; x < 186; x += 2) r.set(x, yy, mix(th.paper, th.ink, 0.35));
  if (rec.date) text(r, 112, 88, wrap(rec.date, 18, 1)[0], th.ink);
  const parts = rec.participants || [];
  if (parts.length) text(r, 112, 98, wrap('DE ' + parts.join(' + '), 18, 1)[0], th.name !== 'terror' ? th.band : th.accent);
  const rating = +rec.rating || 0;
  if (rating > 0) { drawRating(r, 112, 110, rating, th.gold, mix(th.paper, K, 0.5)); text(r, 154, 110, fmt1(rating), th.ink); }
  const st = rec.stamp || {};
  if (st.text) { const s = renderStamp({ ...st, theme: th.name, scale: 1 }); r.paste(s, 104 - s.w, 119 - s.h); }
  return outline(pad(r));
}

// ============================================================ pôster / convite
function renderInvitePosterV1(rec, assets = null) {
  const th = themeOf(rec);
  const [W, H] = rec.format === 'quadrado' ? [128, 128] : [108, 192];
  const r = background(rec, assets, W, H, th, 0.35);
  const panelH = H > W ? 54 : 42;
  darkenRows(r, 20, 80, th.dark, 0.35);
  r.rect(0, H - panelH, W, panelH, th.dark); r.rect(0, H - panelH, W, 1, th.band); r.rect(0, H - panelH + 1, W, 1, K);
  r.frame(0, 0, W, H, K); r.frame(1, 1, W - 2, H - 2, th.band, 2); r.frame(3, 3, W - 6, H - 6, K);
  r.rect(4, 4, W - 8, 16, th.band); r.rect(4, 4, W - 8, 1, mix(th.band, WHITE, 0.4)); r.rect(4, 20, W - 8, 1, K);
  textC(r, W / 2, 5, wrap(rec.header || 'CONVITE', Math.floor((W - 12) / 8), 1)[0], WHITE, 2, true);
  if (th.name === 'natal') {
    for (let x = 4; x < W - 4; x++) { const b = R(1.5 + 1.5 * Math.sin(x / 3)); for (let yy = 21; yy < 21 + b; yy++) r.set(x, yy, WHITE); }
    for (const [hX, hY] of [[8, 22], [W - 16, 22]]) {
      r.ell(hX + 2, hY + 2, 2.5, 1.5, hx('1e7a34')); r.ell(hX + 6, hY + 2, 2.5, 1.5, hx('3cc850')); r.set(hX + 4, hY + 2, hx('e8303a')); r.set(hX + 4, hY + 1, hx('e8303a'));
    }
  } else if (th.name === 'terror') {
    for (let x = 6; x < W - 6; x += 7) { const ln = 2 + ((x * 7) % 6); r.rect(x, 21, 1, ln, hx('a01828')); r.set(x, 21 + ln, hx('e8303a')); }
  }
  let y = 30;
  for (const l of wrap(rec.title || 'SESSÃO KAMIHUB', Math.floor((W - 10) / 8), 3)) { textC(r, W / 2, y, l, WHITE, 2, true); y += 18; }
  for (const l of wrap(rec.subtitle || '', Math.floor((W - 10) / 4), 3)) { textC(r, W / 2, y, l, th.gold, 1, true); y += 9; }
  y = H - panelH + 5;
  if (rec.date) { textC(r, W / 2, y, wrap(rec.date, Math.floor((W - 10) / 4), 1)[0], th.gold, 1); y += 10; }
  for (const l of (rec.lines || []).slice(0, 3)) { textC(r, W / 2, y, wrap(l, Math.floor((W - 10) / 4), 1)[0], th.name === 'terror' ? th.text : WHITE, 1); y += 9; }
  if (rec.code) {
    const cw = textW(rec.code, 2) + 10, cx = R(W / 2 - cw / 2), cy = H - 18;
    r.rect(cx, cy, cw, 13, K); r.rect(cx + 1, cy + 1, cw - 2, 11, th.band); r.rect(cx + 2, cy + 2, cw - 4, 9, mix(th.dark, K, 0.3));
    textC(r, W / 2, cy - 1, rec.code, th.gold, 2);
  }
  return r;
}

// ============================================================ cortina de privacidade
function renderPrivacyCurtainV1(rec, assets = null) {
  const th = themeOf(rec), W = 160, H = 90, BAND = 22;
  const r = new Raster(W, H);
  r.paste(background(rec, assets, W, H - BAND, th, 0.25));
  r.rect(0, H - BAND, W, BAND, th.dark); r.rect(0, H - BAND, W, 1, th.band); r.rect(0, H - BAND + 1, W, 1, K);
  const D = new Raster(W, H), cb = th.band;
  for (let y = 0; y < H - BAND; y++) {
    const wd = R(26 - 10 * Math.sin((Math.min(y, 60) / 60) * Math.PI));
    for (let x = 0; x < wd; x++) {
      let c = Math.floor(x / 3) % 2 === 0 ? cb : dk(cb, 0.75); if (x % 3 === 0) c = mix(cb, WHITE, 0.2);
      D.set(x, y, c); D.set(W - 1 - x, y, c);
    }
  }
  const wd = R(26 - 10 * Math.sin(0.5 * Math.PI));
  for (const x0 of [0, W - wd]) { D.rect(x0, 30, wd, 2, th.gold); D.rect(x0, 30, wd, 1, mix(th.gold, WHITE, 0.5)); }
  D.rect(0, 0, W, 7, cb); D.rect(0, 5, W, 1, th.gold);
  for (let x = 5; x < W; x += 10) D.ell(x, 7, 4, 3, cb);
  D.rect(0, 0, W, 1, mix(cb, WHITE, 0.35));
  r.paste(outline(D));
  return r;
}

// ============================================================ sprite / figurinha
function renderSpriteGridV1(rec) {
  const size = parseInt(rec.size || 16, 10);
  const pal = {}; for (const [k, v] of Object.entries(rec.palette || {})) pal[k] = hx(v);
  let r = new Raster(size + 2, size + 2);
  (rec.rows || []).slice(0, size).forEach((row, y) => [...row].slice(0, size).forEach((ch, x) => { if (pal[ch]) r.set(x + 1, y + 1, pal[ch]); }));
  if (rec.bevel) r = bevel(r);
  if (rec.outline !== false) r = outline(r);
  return r;
}

// ============================================================ validador seguro
const HEX_RE = /^#?([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
const SCENE_SPEC = { sky: ['hexlist', 6], horizon: ['num', 0.4, 0.95, 0.72], ground: ['hex'], silhouetteColor: ['hex'],
  celestial: ['obj', { type: ['enum', CELESTIALS, 'lua'], x: ['num', 0, 1, 0.75], y: ['num', 0, 1, 0.25], size: ['int', 0, 30, 0] }],
  weather: ['enum', WEATHERS, 'nenhum'], intensity: ['num', 0, 1, 0.5], silhouettes: ['enumlist', SILHOUETTES, 6], seed: ['int', 0, 99999, 7] };
const COLORS_SPEC = Object.fromEntries(['band', 'accent', 'accent2', 'ink', 'paper', 'text', 'dark', 'gold', 'stamp'].map((k) => [k, ['hex']]));
const THEME_ENUM = ['enum', ['natal', 'terror', 'neutro'], 'neutro'];
const COMMON = { theme: THEME_ENUM, colors: ['obj', COLORS_SPEC], background: ['enum', ['scene', 'image', 'cena', 'imagem'], 'scene'], proceduralScene: ['obj', SCENE_SPEC] };
const STAMP_SPEC = { text: ['str', 28, ''], color: ['hex'], angle: ['num', -30, 30, -8], scale: ['int', 1, 2, 1] };
export const SPECS = {
  ticket: { ...COMMON, title: ['str', 40, 'SESSÃO KAMIHUB'], subtitle: ['str', 70, ''], date: ['str', 24, ''], duration: ['str', 12, ''],
    participants: ['strlist', 4, 12], rating: ['rating'], admit: ['int', 1, 9, 2], stamp: ['obj', STAMP_SPEC] },
  postcard: { ...COMMON, title: ['str', 33, 'KAMIHUB'], subtitle: ['str', 60, ''], date: ['str', 18, ''], participants: ['strlist', 4, 12], rating: ['rating'], stamp: ['obj', STAMP_SPEC] },
  stamp: { ...STAMP_SPEC, theme: THEME_ENUM, scale: ['int', 1, 2, 2] },
  sprite: { size: ['enum', [16, 32, 48, 64], 16], rows: ['rows'], palette: ['palette'], outline: ['bool', true], bevel: ['bool', false], scales: ['intlist', [1, 2, 4, 8], [1, 4, 8]] },
  poster: { ...COMMON, header: ['str', 12, 'CONVITE'], title: ['str', 36, 'SESSÃO KAMIHUB'], subtitle: ['str', 60, ''], date: ['str', 26, ''],
    lines: ['strlist', 3, 26], code: ['str', 8, ''], format: ['enum', ['vertical', 'quadrado'], 'vertical'] },
  curtain: { ...COMMON },
  pixelize: { theme: THEME_ENUM, width: ['int', 8, 320, 160], height: ['int', 8, 320, 90], palette: ['hexlist', 32], mergeTheme: ['bool', true],
    dither: ['bool', true], ditherStrength: ['int', 0, 96, 32], darken: ['num', 0, 0.9, 0], tint: ['hex'], tintStrength: ['num', 0, 1, 0],
    revealLevel: ['int', 1, 5, 5], sampling: ['enum', ['nearest', 'average'], 'nearest'] },
};
const TOOL_ALIASES = { ticket: 'ticket', ingresso: 'ticket', postcard: 'postcard', cartao: 'postcard', cartao_postal: 'postcard', stamp: 'stamp', carimbo: 'stamp',
  sprite: 'sprite', avatar: 'sprite', figurinha: 'sprite', poster: 'poster', convite: 'poster', curtain: 'curtain', cortina: 'curtain', pixelize: 'pixelize', pixelizar: 'pixelize' };
const ALIASES = { backgroundImage: 'background', cena: 'proceduralScene', tema: 'theme', titulo: 'title', subtitulo: 'subtitle', data: 'date', duracao: 'duration',
  participantes: 'participants', nota: 'rating', carimbo: 'stamp', texto: 'text', cor: 'color', angulo: 'angle', revelar: 'revealLevel', largura: 'width', altura: 'height', paleta: 'palette' };
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isTxt = (v) => typeof v === 'string' || (typeof v === 'number' && isFinite(v));
function normHex(v) {
  if (typeof v === 'string' && HEX_RE.test(v.trim())) { let s = v.trim().replace(/^#/, ''); if (s.length === 3) s = s.split('').map((c) => c + c).join(''); return '#' + s.toLowerCase(); }
  return null;
}
function num(v, d) { if (v === null || v === undefined || v === '' || typeof v === 'boolean') return d; const f = Number(v); return isFinite(f) ? f : d; }
function sanitize(spec, objIn, warns, path = '') {
  const src = isObj(objIn) ? objIn : {};
  const obj = Object.create(null);
  for (const [k, v] of Object.entries(src)) obj[Object.hasOwn(ALIASES, k) ? ALIASES[k] : k] = v;
  for (const k of Object.keys(obj)) if (!Object.hasOwn(spec, k) && k !== 'tool') warns.push('campo ignorado: ' + path + k);
  const out = {};
  for (const [k, sp] of Object.entries(spec)) {
    const v = obj[k], t = sp[0];
    if (t === 'str') out[k] = isTxt(v) ? cleanText(v, sp[1]) : sp[2];
    else if (t === 'strlist') out[k] = (Array.isArray(v) ? v : []).slice(0, sp[1]).filter(isTxt).map((i) => cleanText(i, sp[2])).filter(Boolean);
    else if (t === 'num' || t === 'int') {
      const f = Math.max(sp[1], Math.min(sp[2], num(v, sp[3]))); out[k] = t === 'int' ? R(f) : f;
      if (v != null && num(v, null) === null) warns.push('número inválido em ' + path + k);
    } else if (t === 'rating') out[k] = Math.max(0, Math.min(5, R(num(v, 0) * 2) / 2));
    else if (t === 'enum') {
      const vv = typeof v === 'string' ? v.toLowerCase().trim() : v; out[k] = sp[1].includes(vv) ? vv : sp[2];
      if (v != null && !sp[1].includes(vv)) warns.push('valor inválido em ' + path + k + ': ' + String(v).slice(0, 20));
    } else if (t === 'enumlist') out[k] = (Array.isArray(v) ? v : []).filter((x) => typeof x === 'string' && sp[1].includes(x.toLowerCase())).map((x) => x.toLowerCase()).slice(0, sp[2]);
    else if (t === 'hex') { out[k] = normHex(v); if (v != null && v !== '' && !out[k]) warns.push('cor inválida em ' + path + k); }
    else if (t === 'hexlist') out[k] = (Array.isArray(v) ? v : []).map(normHex).filter(Boolean).slice(0, sp[1]);
    else if (t === 'bool') out[k] = typeof v === 'boolean' ? v : sp[1];
    else if (t === 'obj') out[k] = sanitize(sp[1], v, warns, path + k + '.');
    else if (t === 'intlist') { const l = (Array.isArray(v) ? v : []).filter((x) => typeof x === 'number' && sp[1].includes(Math.trunc(x))).map((x) => Math.trunc(x)); out[k] = l.length ? l : sp[2].slice(); }
    else if (t === 'rows') { const rows = (Array.isArray(v) ? v : []).slice(0, 32).map((x) => String(x).replace(/[^\x21-\x7e]/g, '.').slice(0, 32)); out[k] = rows.length ? rows : ['.']; }
    else if (t === 'palette') {
      const pal = {};
      if (isObj(v)) for (const [kk, vv] of Object.entries(v)) { const h = normHex(vv); if (kk.length === 1 && !'. '.includes(kk) && h && Object.keys(pal).length < 24) pal[kk] = h; }
      out[k] = pal;
    }
  }
  return out;
}
/** Aceita objeto ou string (com ou sem ```json). Nunca lança exceção; retorna { ok, tool, recipe, warnings }. */
function validateRecipeV1(input) {
  const warns = [];
  let data = input;
  if (typeof data === 'string') {
    let s = data.trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
    const a = s.indexOf('{'), b = s.lastIndexOf('}');
    try { data = JSON.parse(a >= 0 && b > a ? s.slice(a, b + 1) : s); } catch (e) { warns.push('JSON inválido: ' + String(e.message).slice(0, 80)); data = null; }
  }
  if (!isObj(data)) { const recipe = sanitize(SPECS.ticket, {}, warns); recipe.tool = 'ticket'; return { ok: false, tool: 'ticket', recipe, warnings: warns.length ? warns : ['receita vazia'] }; }
  const key = data.tool ?? data.ferramenta;
  const alias = typeof key === 'string' ? key.toLowerCase().trim() : '';
  let tool = Object.hasOwn(TOOL_ALIASES, alias) ? TOOL_ALIASES[alias] : null;
  if (!tool) { warns.push('ferramenta desconhecida, usando ingresso'); tool = 'ticket'; }
  const recipe = sanitize(SPECS[tool], data, warns); recipe.tool = tool;
  if (tool === 'sprite' && Math.max(recipe.rows.length, ...recipe.rows.map((x) => x.length)) > 16) recipe.size = 32;
  return { ok: true, tool, recipe, warnings: warns };
}

/** Valida e renderiza qualquer receita. assets.backgroundImage = imagem real (pôster TMDB, captura etc.). */
export function render(recipe, assets = null) {
  const v = validateRecipe(recipe), rec = v.recipe;
  let out;
  switch (v.tool) {
    case 'ticket': out = renderTicket(rec, assets); break;
    case 'postcard': out = renderPostcard(rec, assets); break;
    case 'stamp': out = renderStamp(rec); break;
    case 'sprite': out = renderSpriteGrid(rec); break;
    case 'poster': out = renderInvitePoster(rec, assets); break;
    case 'curtain': out = renderPrivacyCurtain(rec, assets); break;
    default: {
      const th = themeOf(rec); let img = (assets || {}).backgroundImage;
      if (!img) { img = renderScene(null, rec.width, rec.height, th); v.warnings.push('sem imagem: usando cena procedural'); }
      out = pixelizeImage(img, rec, th);
    }
  }
  out.validation = v;
  return out;
}

// ============================================================ exportação (nearest-neighbor, sem anti-aliasing)
export function toImageData(r) {
  const d = new Uint8ClampedArray(r.w * r.h * 4);
  for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) { const c = r.p[y][x]; if (c) d.set(c, (y * r.w + x) * 4); }
  return new ImageData(d, r.w, r.h);
}
export function toCanvas(r, scale = 1, canvas = null) {
  scale = Math.max(1, Math.min(16, scale | 0));
  const base = document.createElement('canvas'); base.width = r.w; base.height = r.h;
  base.getContext('2d').putImageData(toImageData(r), 0, 0);
  const cv = canvas || document.createElement('canvas'); cv.width = r.w * scale; cv.height = r.h * scale;
  const ctx = cv.getContext('2d'); ctx.imageSmoothingEnabled = false; ctx.clearRect(0, 0, cv.width, cv.height);
  ctx.drawImage(base, 0, 0, cv.width, cv.height);
  return cv;
}
export function toDataURL(r, scale = 4) { return toCanvas(r, scale).toDataURL('image/png'); }
export function toPNGBlob(r, scale = 4) { return new Promise((res) => toCanvas(r, scale).toBlob(res, 'image/png')); }

// ============================================================ presets (iguais aos do Python)
const OF_SCENE = { sky: ['#0e0408', '#2a0a10', '#5a1018', '#8a1020'], horizon: 0.68, celestial: { type: 'lua_sangue', x: 0.7, y: 0.26, size: 0 },
  weather: 'cinzas', intensity: 0.5, silhouettes: ['estrada', 'milharal', 'espantalho', 'corvos', 'olhos'], seed: 23 };
export const PRESETS = {
  olhos_famintos_ingresso: { tool: 'ticket', theme: 'terror', title: 'Olhos Famintos', subtitle: 'Ele volta a cada 23 primaveras...', date: 'Sex 13/12 23h', duration: '1h30',
    participants: ['Kai', 'Lia'], rating: 4.5, admit: 2, stamp: { text: 'Sessão Maldita', color: '#e8303a', angle: -10 }, background: 'scene', proceduralScene: OF_SCENE },
  olhos_famintos_cartao: { tool: 'postcard', theme: 'terror', title: 'Olhos Famintos', subtitle: 'Sobrevivemos à estrada do milharal juntos!', date: 'Sexta 13 de dezembro',
    participants: ['Kai', 'Lia'], rating: 4.5, stamp: { text: 'Sobrevivi', color: '#e8303a', angle: 12 }, background: 'scene', proceduralScene: OF_SCENE },
  olhos_famintos_carimbo: { tool: 'stamp', theme: 'terror', text: 'Corre do Creeper', color: '#e8303a', angle: -12, scale: 2 },
  olhos_famintos_poster: { tool: 'poster', theme: 'terror', header: 'Convite', title: 'Maratona de Terror', subtitle: 'Olhos Famintos 1, 2 e 3', date: 'Sex 13/12 · 22h',
    lines: ['Traga pipoca e coragem', 'Sessão Maldita'], code: 'E5YGY9', format: 'vertical', background: 'scene', proceduralScene: OF_SCENE },
  olhos_famintos_avatar: { tool: 'sprite', size: 16, outline: true, bevel: false, scales: [1, 4, 8],
    rows: ['................', '......nnnn......', '.....nnnnnn.....', '..nnnnnnnnnnnn..', 'v...ssssssss...v', 'vv..sRRssRRs..vv', 'vvv.ssssssss.vvv', 'vvvvsEWEWEWsvvvv',
      'vvvv.ssssss.vvvv', 'vvv..cccccc..vvv', 'vv..cccccccc..vv', 'v...cccccccc...v', '....cccccccc....', '....ccc..ccc....', '....nn....nn....', '................'],
    palette: { n: '#3a2a20', s: '#9aa88a', R: '#e8303a', E: '#1a1020', W: '#e8dcc0', v: '#5a2890', c: '#4a3a30' } },
  olhos_famintos_cortina: { tool: 'curtain', theme: 'terror', background: 'scene', proceduralScene: OF_SCENE },
  natal_ingresso: { tool: 'ticket', theme: 'natal', title: 'Esqueceram de Mim', subtitle: 'Maratona de Natal na lareira!', date: 'Qua 24/12 20h', duration: '1h43',
    participants: ['Kai', 'Lia'], rating: 5, admit: 2, stamp: { text: 'Natal!', angle: 8 }, background: 'scene',
    proceduralScene: { celestial: { type: 'lua', x: 0.16, y: 0.22 }, weather: 'neve', intensity: 0.7, silhouettes: ['montanhas', 'floresta', 'cabana'] } },
  natal_convite_quadrado: { tool: 'poster', theme: 'natal', title: 'Noite de Natal', subtitle: 'Chocolate quente + filme', date: '24/12 · 21h', lines: ['Sala Cinema a Dois'],
    code: 'NATAL1', format: 'quadrado', background: 'scene' },
  gato_vampiro_avatar: { tool: 'sprite', size: 16, outline: true, bevel: true,
    rows: ['................', '..k..........k..', '..kk........kk..', '..kPk......kPk..', '..kkkkkkkkkkkk..', '.kkkkkkkkkkkkkk.', '.kkRRkkkkkkRRkk.', '.kkWRkkkkkkRWkk.',
      '.kPkkkkPPkkkkPk.', '.kkkkkWkkWkkkkk.', '..kkkkkkkkkkkk..', '..VkkkkkkkkkkV..', '.VVVkkkkkkkkVVV.', 'VVVVkkkkkkkkVVVV', 'VVVV.kk..kk.VVVV', '................'],
    palette: { k: '#3a3048', P: '#ff8cc8', R: '#e8303a', W: '#ffffff', V: '#a01828' } },
  carimbo_chorei: { tool: 'stamp', theme: 'neutro', text: 'Chorei', color: '#3c8cff', angle: 6, scale: 2 },
  carimbo_plot_twist: { tool: 'stamp', theme: 'neutro', text: 'Plot Twist', color: '#a050e0', angle: -6, scale: 2 },
  cortina_natal: { tool: 'curtain', theme: 'natal', background: 'scene' },
  cidade_ufo_cartao: { tool: 'postcard', theme: 'neutro', title: 'Eles Estão Aqui', subtitle: 'Vimos a nave em cima da cidade!', date: 'Sab 20/12', participants: ['Kai', 'Lia'],
    rating: 4, stamp: { text: 'Plot Twist', angle: 10 },
    proceduralScene: { celestial: { type: 'lua_crescente', x: 0.2, y: 0.2 }, weather: 'estrelas', intensity: 0.8, silhouettes: ['cidade', 'nave'] } },
  adivinha_a_imagem: { tool: 'pixelize', theme: 'terror', width: 160, height: 90, revealLevel: 2, dither: true, sampling: 'average' },
};

// ============================================================ v2.0 ULTRA-DETALHADO
export const VERSION = '2.0';
const hh = (a, b, s = 0) => { a = Math.abs(Math.trunc(a)); b = Math.abs(Math.trunc(b)); return (a * 7919 + b * 104729 + a * b * 31 + s * 7717 + 12345) % 1000003; };
const dist = (ax, ay, bx, by) => Math.sqrt((ax - bx) * (ax - bx) + (ay - by) * (ay - by));
const AV = {"macros":{
"body":[["e","P",16,25.5,7.5,5],["e","P",8.5,24.5,2,2.5],["e","P",23.5,24.5,2,2.5],["sep"],["e","S",16,26.5,4.5,3.2]],
"hbody":[["e","A",16,26,7.5,5],["sep"],["e","S",8.5,25,1.8,2.2],["e","S",23.5,25,1.8,2.2]],
"hhead":[["e","S",5.5,15,1.6,2.2],["e","S",26.5,15,1.6,2.2],["sep"],["e","S",16,14,9.8,8.8]],
"fringe":[["e","P",16,8,10.8,5.5],["p","P",[[6,8],[26,8],[25,13],[22,10],[19,12],[16,10],[13,12],[10,10],[7,13]]]]
},
"species":{
"gato":{"colors":{"primary":"#ff9a3c","secondary":"#fff0dc","accent":"#d06a1c","eyes":"#2a1a30"},"ops":[["use","body"],["sep"],["t","P",5,12,8,1,13,6],["t","P",27,12,24,1,19,6],["e","P",16,13.5,10.5,9],["sep"],["t","B",7,9,8,4,11,7],["t","B",25,9,24,4,21,7],["x","A",[[15,5],[16,5],[15,6],[16,6],[11,6],[20,6],[11,7],[20,7]]],["e","S",16,18.5,3.5,2],["x","N",[[15,17],[16,17]]],["l","D",2,16,6,17],["l","D",2,19,6,18],["l","D",29,16,25,17],["l","D",29,19,25,18],["x","A",[[12,8],[15,7],[16,7],[19,8],[7,14],[24,14]]],["x","S",[[13,6],[14,6],[8,11],[23,11]]],["x","B",[[8,16],[23,16]]]]},
"cachorro":{"colors":{"primary":"#d8a060","secondary":"#fff0dc","accent":"#7a4a2a","eyes":"#2a1a30"},"ops":[["use","body"],["sep"],["e","P",16,13.5,10.5,9],["sep"],["e","A",6.5,15,3,6.5],["e","A",25.5,15,3,6.5],["sep"],["e","A",20.5,12.5,3,2.5],["sep"],["e","S",16,18.5,5,3.2],["e","D",16,16.6,2,1.2]]},
"coelho":{"colors":{"primary":"#f4f0ff","secondary":"#ffd8e8","accent":"#ff9ac8","eyes":"#2a1a30"},"ops":[["use","body"],["sep"],["e","P",11,6.5,2.6,6],["e","P",21,6.5,2.6,6],["e","P",16,13.5,10.5,9],["e","B",11,6.5,1,4.2],["e","B",21,6.5,1,4.2],["x","N",[[15,17],[16,17]]],["x","W",[[11,9],[12,8],[13,8]]],["x","S",[[13,10],[15,11],[16,11],[18,10]]],["x","A",[[8,24],[9,23],[22,23],[23,24]]],["x","B",[[9,18],[22,18]]]]},
"pinguim":{"nomouth":1,"colors":{"primary":"#2a3a6a","secondary":"#ffffff","accent":"#ff8c2a","eyes":"#1a1020"},"ops":[["e","A",12,29.5,2.5,1.2],["e","A",20,29.5,2.5,1.2],["sep"],["e","P",16,25.5,8,5],["e","P",7.5,24,2,4],["e","P",24.5,24,2,4],["sep"],["e","S",16,26,5,3.8],["sep"],["e","P",16,13.5,10.5,9],["sep"],["e","S",12,15,4.5,4.5],["e","S",20,15,4.5,4.5],["e","S",16,18,6,3.5],["x","S",[[15,6],[14,7],[13,7],[14,8]]],["x","A",[[12,30],[20,30]]],["x","B",[[9,16],[10,16],[21,16],[22,16]]],["x","P",[[13,22],[18,22]]],["x","O",[[15,23],[16,23]]],["x","Y",[[15,22],[16,22]]],["x","M",[[15,25],[16,26],[17,25]]]],"over":[["t","A",14,17,18,17,16,20]]},
"raposa":{"colors":{"primary":"#ff8c2a","secondary":"#fff4e8","accent":"#3a2030","eyes":"#2a1a30"},"ops":[["use","body"],["sep"],["t","P",5,12,9,1,13,8],["t","P",27,12,23,1,19,8],["e","P",16,13.5,10.5,9],["sep"],["t","A",8,4,9,1,10,4],["t","A",24,4,23,1,22,4],["p","S",[[5,15],[11,15],[16,22],[9,21]]],["p","S",[[27,15],[21,15],[16,22],[23,21]]],["x","D",[[15,20],[16,20]]],["x","S",[[12,7],[13,8],[15,6],[16,6],[18,8],[19,7],[15,9],[16,9],[7,14],[24,14]]],["x","Y",[[15,7],[16,7]]],["x","P",[[9,16],[22,16]]],["x","N",[[15,19],[16,19]]]]},
"coruja":{"nomouth":1,"colors":{"primary":"#8a6a4a","secondary":"#f0e0c0","accent":"#ffd23c","eyes":"#1a1020"},"ops":[["use","body"],["sep"],["t","P",5,9,7,2,12,6],["t","P",27,9,25,2,20,6],["e","P",16,13.5,10.5,9],["sep"],["e","S",12,14,4.2,4.2],["e","S",20,14,4.2,4.2],["x","D",[[13,26],[15,27],[16,27],[18,26]]],["x","S",[[13,7],[14,8],[15,9],[16,9],[17,8],[18,7]]],["x","P",[[13,24],[14,25],[15,24],[16,24],[17,25],[18,24],[15,27],[16,27]]],["x","Y",[[13,23],[17,23]]]],"over":[["t","A",15,17,17,17,16,20]]},
"urso":{"colors":{"primary":"#a0703c","secondary":"#f0d0a8","accent":"#6e4020","eyes":"#2a1a30"},"ops":[["use","body"],["sep"],["e","P",7,6.5,3.5,3.5],["e","P",25,6.5,3.5,3.5],["e","P",16,13.5,10.5,9],["sep"],["e","A",7,6.5,1.8,1.8],["e","A",25,6.5,1.8,1.8],["sep"],["e","S",16,18.5,4.5,3],["e","D",16,16.8,1.6,1],["x","S",[[13,9],[14,10],[15,10],[16,10],[17,10],[18,9],[9,24],[22,24]]],["x","B",[[8,17],[23,17]]],["x","Y",[[6,5],[7,5],[24,5],[25,5]]]]},
"sapo":{"face":[0,-5],"hatY":1,"colors":{"primary":"#6cd860","secondary":"#e8ffb0","accent":"#3a9a3a","eyes":"#1a1020"},"ops":[["use","body"],["sep"],["e","P",11.5,8.5,4,3.5],["e","P",20.5,8.5,4,3.5],["e","P",16,15,11.5,8],["sep"],["e","S",11.5,9,2.6,2.2],["e","S",20.5,9,2.6,2.2],["x","A",[[8,16],[9,17],[23,16],[22,17],[15,13],[16,13]]]]},
"axolote":{"colors":{"primary":"#ffa8cc","secondary":"#ffe0ee","accent":"#e05090","eyes":"#1a1020"},"ops":[["use","body"],["sep"],["e","A",4.5,9.5,2.6,1.3],["e","A",3.5,13.5,2.6,1.3],["e","A",4.5,17.5,2.6,1.3],["e","A",27.5,9.5,2.6,1.3],["e","A",28.5,13.5,2.6,1.3],["e","A",27.5,17.5,2.6,1.3],["sep"],["e","P",16,14,10.5,8.2],["x","W",[[4,9],[3,13],[4,17],[27,9],[28,13],[27,17]]],["x","S",[[11,8],[12,7],[13,7]]],["x","B",[[13,10],[15,9],[16,9],[18,10],[8,15],[9,16],[22,16],[23,15]]]]},
"alien":{"colors":{"primary":"#8ef08e","secondary":"#c8ffc8","accent":"#5ae8b0","eyes":"#1a1020"},"ops":[["l","P",11,6,8,2],["l","P",20,6,23,2],["e","A",8.5,2.5,1.4,1.4],["e","A",23.5,2.5,1.4,1.4],["sep"],["e","P",16,26,6,4.5],["sep"],["e","S",16,27,3.5,2.5],["sep"],["e","P",16,13,11,9.5]]},
"robo":{"hatY":1,"colors":{"primary":"#b8c0d0","secondary":"#2a3a5a","accent":"#7ae8ff","eyes":"#7ae8ff"},"ops":[["r","R",14,1,4,2],["r","M",15,3,2,2],["sep"],["r","P",6,5,20,16],["sep"],["r","M",4,10,2,6],["r","M",26,10,2,6],["sep"],["r","S",8,10,16,7],["sep"],["r","P",10,21,12,8],["sep"],["r","S",13,23,6,3],["x","A",[[14,24],[17,24]]],["x","R",[[15,24],[16,24]]],["l","M",8,6,14,6],["l","S",18,7,23,7],["x","A",[[8,7],[10,7],[12,7],[19,7],[22,7],[7,18],[24,18]]],["x","W",[[7,6],[8,6],[9,6],[15,1]]],["x","D",[[12,18],[14,18],[16,18],[18,18],[20,18]]],["x","M",[[11,22],[20,22],[11,27],[20,27]]],["x","C",[[9,11],[10,11],[11,11]]]]},
"fantasma":{"colors":{"primary":"#f4f4ff","secondary":"#c8c8e8","accent":"#ff8cb4","eyes":"#2a2050"},"ops":[["e","P",4.5,18,2,3],["e","P",27.5,18,2,3],["e","P",16,13,10.5,9],["r","P",6,13,20,14],["e","P",8,27,2.5,2.5],["e","P",13,27.5,2.5,2.5],["e","P",19,27.5,2.5,2.5],["e","P",24,27,2.5,2.5],["x","W",[[10,8],[11,7],[12,7],[13,7]]],["x","C",[[7,23],[11,26],[15,24],[20,25],[24,23],[9,22],[14,23],[17,23],[22,22]]],["x","M",[[8,24],[15,25],[23,24]]]]},
"morcego":{"colors":{"primary":"#5a4a6a","secondary":"#c8a0c0","accent":"#3a2a4a","eyes":"#ffd23c"},"ops":[["p","A",[[9,21],[2,15],[3,20],[1,22],[4,24],[3,27],[9,27]]],["p","A",[[23,21],[30,15],[29,20],[31,22],[28,24],[29,27],[23,27]]],["sep"],["e","P",16,25.5,6.5,5],["sep"],["e","S",16,26.5,3.5,3],["sep"],["t","P",5,13,6,2,13,7],["t","P",27,13,26,2,19,7],["e","P",16,13.5,10,8.5],["sep"],["t","B",7,10,7,5,11,8],["t","B",25,10,25,5,21,8],["l","V",3,18,6,25],["l","V",28,18,25,25],["x","B",[[4,21],[27,21],[9,17],[22,17]]],["x","S",[[13,8],[14,9],[15,9],[16,9],[17,9],[18,8]]],["x","R",[[15,23],[16,23],[16,24]]],["x","Y",[[14,23],[17,23],[15,24]]]]},
"caveira":{"nomouth":1,"expr":"olhos_brilhando","colors":{"primary":"#f0ecdc","secondary":"#d8d0c0","accent":"#3a3048","eyes":"#e8303a"},"ops":[["e","A",16,26,7.5,5],["sep"],["e","P",16,12.5,10,9],["r","P",11,17,10,6],["sep"],["e","D",12,14,3,3],["e","D",20,14,3,3],["t","D",15,19,17,19,16,17],["x","D",[[13,22],[15,22],[16,22],[18,22]]],["x","S",[[20,6],[21,7],[21,8]]]]},
"abobora":{"colors":{"primary":"#ff8c2a","secondary":"#c85a10","accent":"#3a9a3a","eyes":"#ffd23c"},"ops":[["e","V",16,26.5,6.5,4.5],["sep"],["r","A",15,3,2,4],["e","A",19.5,4.5,2.5,1.2],["sep"],["e","P",16,14,11,8.5],["sep"],["l","S",11,7,11,21],["l","S",20,7,20,21]]},
"vampiro":{"expr":"sorriso_vampiro","colors":{"primary":"#2a2030","secondary":"#e8e0f0","accent":"#a01828","eyes":"#e8303a"},"ops":[["p","A",[[5,19],[11,24],[21,24],[27,19],[26,30],[6,30]]],["sep"],["e","P",16,26,7,5],["sep"],["t","W",13,21,19,21,16,27],["sep"],["t","S",4,12,7,14,7,17],["t","S",28,12,25,14,25,17],["e","S",16,14,9.8,8.8],["sep"],["e","P",16,7.5,10,4.5],["r","P",6,7,3,6],["r","P",23,7,3,6],["t","P",12,10,20,10,16,13],["x","G",[[12,22],[19,22],[13,23],[18,23],[15,25],[16,25]]],["x","R",[[15,23],[16,23],[16,24]]],["x","W",[[15,24]]],["x","N",[[9,17],[22,17]]]]},
"dragao":{"colors":{"primary":"#5ac86a","secondary":"#f0e0a0","accent":"#ff8c2a","eyes":"#1a1020"},"ops":[["p","A",[[9,21],[1,14],[3,22],[2,25],[9,27]]],["p","A",[[23,21],[31,14],[29,22],[30,25],[23,27]]],["sep"],["use","body"],["sep"],["t","G",8,9,8,1,12,7],["t","G",24,9,24,1,20,7],["sep"],["e","P",16,13.5,10.5,8.5],["e","P",16,18.5,6.5,3.5],["sep"],["t","A",14,5,18,5,16,1],["x","D",[[14,17],[17,17]]],["x","A",[[14,26],[15,26],[16,26],[17,26],[14,28],[15,28],[16,28],[17,28]]],["x","S",[[15,8],[16,8],[14,9],[17,9],[10,10],[21,10],[7,12],[24,12]]],["x","G",[[15,9],[16,9]]],["x","A",[[15,10],[16,10]]],["l","O",4,19,6,25],["l","O",27,19,25,25],["x","Y",[[5,20],[26,20],[15,24],[16,24]]]]},
"creeper":{"expr":"misterioso","colors":{"primary":"#5ac850","secondary":"#3a9a3a","accent":"#9aef8a","eyes":"#1a1020"},"ops":[["r","S",10,26,5,4],["r","S",17,26,5,4],["sep"],["r","P",11,21,10,7],["sep"],["r","P",6,4,20,18],["sep"],["x","S",[[8,6],[12,8],[20,6],[23,9],[9,17],[22,18],[15,5],[18,19],[7,12],[24,12],[12,23],[19,24],[15,25]]],["x","A",[[10,10],[21,13],[7,20],[17,7],[24,15],[13,20],[19,9]]]]},
"cavaleiro":{"nomouth":1,"expr":"determinado","colors":{"primary":"#b8c0d0","secondary":"#2a2a3a","accent":"#e8303a","eyes":"#7ae8ff"},"ops":[["e","A",17,3.5,3,2.5],["e","A",20.5,2.5,2,1.5],["sep"],["e","P",16,26,7.5,5],["sep"],["e","P",16,13.5,10,9],["r","P",6,14,20,8],["sep"],["r","S",8,12,16,5],["x","S",[[12,19],[15,19],[16,19],[19,19],[13,20],[18,20]]],["x","A",[[15,26],[16,26],[15,27],[16,27]]]]},
"mago":{"nomouth":1,"colors":{"primary":"#5a3aa0","secondary":"#ffd0a8","accent":"#f0f0ff","eyes":"#2a1a30"},"ops":[["e","P",16,26,8,5.5],["sep"],["r","G",9,27,14,1],["sep"],["use","hhead"],["sep"],["r","A",10,11,4,1],["r","A",18,11,4,1]],"over":[["p","A",[[7,16],[25,16],[23,24],[16,30],[9,24]]],["r","A",13,17,6,2]]},
"humano_curto":{"colors":{"primary":"#5a3020","secondary":"#ffd0a8","accent":"#3c8cff","eyes":"#2a1a30"},"ops":[["use","hbody"],["sep"],["use","hhead"],["sep"],["use","fringe"],["r","P",6,8,3,6],["r","P",23,8,3,6]]},
"humano_longo":{"colors":{"primary":"#c8582a","secondary":"#ffd0a8","accent":"#ff5aa8","eyes":"#2a1a30"},"ops":[["r","P",5,9,22,15],["e","P",16,24,11,3],["sep"],["use","hbody"],["sep"],["use","hhead"],["sep"],["use","fringe"],["r","P",5,8,4,14],["r","P",23,8,4,14]]},
"humano_coquinhos":{"colors":{"primary":"#2a2238","secondary":"#ffd0a8","accent":"#3cc850","eyes":"#2a1a30"},"ops":[["e","P",6,5,3.6,3.6],["e","P",26,5,3.6,3.6],["sep"],["use","hbody"],["sep"],["use","hhead"],["sep"],["use","fringe"],["x","R",[[8,7],[23,7]]]]},
"humano_cacheado":{"colors":{"primary":"#3a2418","secondary":"#a86a40","accent":"#ffd23c","eyes":"#1a1020"},"ops":[["use","hbody"],["sep"],["use","hhead"],["sep"],["e","P",8,9,3.5,3.5],["e","P",11.5,5.5,3.5,3.5],["e","P",16,4.5,3.8,3.5],["e","P",20.5,5.5,3.5,3.5],["e","P",24,9,3.5,3.5],["e","P",6,13,2.8,3],["e","P",26,13,2.8,3],["e","P",16,8,9,3]]},
"slime":{"face":[0,4],"hatY":4,"colors":{"primary":"#6ad0ff","secondary":"#c8f0ff","accent":"#3c8cff","eyes":"#1a1020"},"ops":[["e","P",16,21,12.5,9],["e","P",16,15,8,7],["sep"],["e","S",16,25,8,3],["e","W",10,14,2,1.5],["x","W",[[13,12]]]]}
},
"expressions":{
"feliz":{"eyes":[["r","E",11,13,2,3],["r","E",19,13,2,3],["x","W",[[11,13],[19,13]]]],"mouth":[["x","D",[[14,17],[15,18],[16,18],[17,17]]]],"extra":[["r","B",8,17,2,1],["r","B",22,17,2,1]]},
"piscando":{"eyes":[["r","E",11,13,2,3],["x","W",[[11,13]]],["x","D",[[18,15],[19,14],[20,14],[21,15]]]],"mouth":[["x","D",[[14,17],[15,18],[16,18],[17,17]]],["x","R",[[16,19]]]],"extra":[["r","B",8,17,2,1],["r","B",22,17,2,1]]},
"bravo":{"eyes":[["r","E",11,14,2,2],["r","E",19,14,2,2],["x","D",[[10,12],[11,12],[12,13],[13,13],[18,13],[19,13],[20,12],[21,12]]]],"mouth":[["x","D",[[14,19],[15,18],[16,18],[17,19]]]],"extra":[["x","R",[[23,9],[25,9],[24,10],[23,11],[25,11]]]]},
"assustado":{"eyes":[["e","W",11.5,14,2.6,2.6],["e","W",20.5,14,2.6,2.6],["x","E",[[11,14],[20,14]]]],"mouth":[["r","D",15,18,2,2]],"extra":[["x","C",[[25,9],[25,10],[24,11],[25,11],[26,11],[25,12]]]]},
"apaixonado":{"eyes":[["x","R",[[10,13],[12,13],[10,14],[11,14],[12,14],[11,15],[19,13],[21,13],[19,14],[20,14],[21,14],[20,15]]],["x","W",[[10,13],[19,13]]]],"mouth":[["x","D",[[14,17],[15,18],[16,18],[17,17]]]],"extra":[["r","B",7,17,3,1],["r","B",22,17,3,1],["x","R",[[25,5],[27,5],[25,6],[26,6],[27,6],[26,7]]]]},
"sono":{"eyes":[["r","D",10,15,3,1],["r","D",19,15,3,1]],"mouth":[["r","D",15,18,2,2]],"extra":[["x","W",[[23,4],[24,4],[25,4],[24,5],[23,6],[24,6],[25,6]]]]},
"oculos_escuros":{"eyes":[["r","D",8,13,7,3],["r","D",17,13,7,3],["r","D",15,13,2,1],["x","W",[[9,13],[10,13],[18,13],[19,13]]]],"mouth":[["x","D",[[14,18],[15,18],[16,18],[17,17]]]],"extra":[]},
"misterioso":{"eyes":[["r","E",11,14,2,2],["r","E",19,14,2,2],["r","D",10,13,4,1],["r","D",18,13,4,1]],"mouth":[["r","D",15,18,2,1]],"extra":[]},
"sorriso_vampiro":{"eyes":[["r","E",11,13,2,3],["r","E",19,13,2,3],["x","W",[[11,13],[19,13]]]],"mouth":[["r","D",13,18,6,1],["x","W",[[14,19],[17,19]]]],"extra":[["r","B",8,17,2,1],["r","B",22,17,2,1]]},
"olhos_brilhando":{"eyes":[["r","E",10,13,3,3],["r","E",19,13,3,3],["x","W",[[10,13],[19,13],[12,15],[21,15]]]],"mouth":[["r","D",14,17,4,2],["r","R",15,18,2,1]],"extra":[["r","B",7,17,2,1],["r","B",23,17,2,1],["x","G",[[4,8],[3,9],[4,9],[5,9],[4,10],[27,8],[26,9],[27,9],[28,9],[27,10]]]]},
"determinado":{"eyes":[["r","E",11,14,2,2],["r","E",19,14,2,2],["x","W",[[11,14],[19,14]]],["x","D",[[9,12],[10,12],[11,12],[12,13],[19,13],[20,12],[21,12],[22,12]]]],"mouth":[["r","D",14,18,4,1]],"extra":[]}
},
"hats":{
"nenhum":{"ops":[]},
"gorro_natal":{"color":"#e8303a","ops":[["p","H",[[6,9],[26,9],[24,4],[17,1],[10,3]]],["p","H",[[17,1],[24,2],[28,6],[24,5]]],["sep"],["e","F",28,7,2,2],["r","F",5,8,22,3],["x","W",[[8,9],[9,9],[10,9],[13,9],[14,9],[16,9],[19,9],[22,9],[27,6],[28,5]]],["x","Y",[[10,5],[11,4],[12,4],[13,3]]],["x","T",[[20,6],[20,7],[21,7],[22,6],[23,6],[22,7]]],["x","G",[[21,6]]]]},
"chapeu_mago":{"color":"#5a2890","ops":[["e","H",16,7.5,12.5,2.2],["p","H",[[9,7],[23,7],[21,3],[26,1],[17,2]]],["sep"],["r","G",9,6,14,1],["x","G",[[13,4],[18,3],[15,5]]],["x","Y",[[25,1]]],["l","V",11,8,21,8],["x","G",[[15,5],[16,5],[15,7],[16,7],[7,7],[23,7],[21,3],[20,4]]],["x","C",[[15,6],[16,6],[24,7]]],["x","D",[[14,6],[17,6]]],["x","Y",[[6,7],[9,6],[10,6],[23,2]]]]},
"chapeu_creeper":{"color":"#5ac850","ops":[["r","H",7,1,18,7],["r","H",5,7,22,2],["sep"],["r","D",10,2,3,2],["r","D",19,2,3,2],["r","D",14,4,4,2],["r","D",13,5,2,2],["r","D",17,5,2,2],["x","T",[[8,3],[23,4],[11,6],[21,1]]]]},
"coroa":{"color":"#ffd23c","ops":[["p","H",[[8,8],[24,8],[24,2],[21,5],[18.5,1],[16,4],[13.5,1],[11,5],[8,2]]],["sep"],["x","R",[[15,6],[16,6]]],["x","C",[[10,6],[21,6]]],["x","W",[[9,3],[13,2]]],["l","O",10,7,21,7],["x","G",[[14,5],[17,5],[13,6],[18,6]]],["x","R",[[15,5],[16,7]]],["x","Y",[[15,5],[11,6],[20,6]]],["x","N",[[16,6]]]]},
"capacete_astronauta":{"color":"#d8d8e8","ops":[["e","Q",16,13.5,13,12],["o","M",16,13.5,13.5,12.5],["sep"],["r","H",7,23,18,3],["x","W",[[7,6],[6,7],[6,8],[8,5],[9,4]]],["x","W",[[9,5],[8,6],[7,7],[6,8],[6,9],[9,24],[10,24],[11,24]]],["x","C",[[10,5],[9,6],[8,7],[7,8],[24,20],[25,19],[26,18],[26,17]]],["x","D",[[14,24],[16,24],[18,24],[21,24],[22,24]]],["x","R",[[22,24]]]]},
"fone_gamer":{"color":"#e8303a","ops":[["p","D",[[5,13],[6,6],[11,2],[21,2],[26,6],[27,13],[25,13],[24,7],[20,4],[12,4],[8,7],[7,13]]],["sep"],["r","H",3,12,5,8],["r","H",24,12,5,8],["sep"],["x","C",[[4,14],[4,15],[27,14],[27,15]]],["l","D",6,19,10,21],["x","R",[[11,21]]],["l","M",11,2,19,2],["x","D",[[4,14],[4,15],[4,16],[4,17],[27,14],[27,15],[27,16],[27,17],[6,16],[25,16]]],["x","W",[[3,13],[4,13],[24,13],[25,13],[12,2],[13,2],[14,2]]],["x","G",[[6,15],[25,15],[11,21]]]]},
"chifres":{"color":"#e8303a","ops":[["p","H",[[6,9],[10,7],[7,1],[5,4]]],["p","H",[[26,9],[22,7],[25,1],[27,4]]]]},
"aureola":{"color":"#ffd23c","ops":[["o","H",16,2.5,7,1.8],["x","Y",[[11,1],[20,1]]]]},
"bandana_ninja":{"color":"#2a2a3a","ops":[["r","H",5,8,22,3],["p","H",[[26,9],[31,7],[30,11]]],["p","H",[[26,10],[30,13],[28,14]]],["sep"],["r","M",14,8,4,3],["x","D",[[15,9],[16,9]]]]},
"chapeu_pirata":{"color":"#2a2030","ops":[["p","H",[[2,9],[30,9],[25,3],[16,1],[7,3]]],["sep"],["l","G",3,8,28,8],["x","W",[[15,4],[16,4],[15,5],[16,5],[14,6],[17,6]]]]},
"laco":{"color":"#ff5aa8","ops":[["t","H",23,5,18,2,18,8],["t","H",23,5,28,2,28,8],["sep"],["r","H",22,4,3,3],["x","W",[[19,3],[27,3]]]]},
"cartola":{"color":"#2a2030","ops":[["r","H",10,1,12,7],["e","H",16,8,11.5,1.8],["sep"],["r","R",10,5,12,2]]},
"orelhas_gato":{"color":"#3a3048","ops":[["t","H",5,10,8,1,13,6],["t","H",27,10,24,1,19,6],["sep"],["t","B",7,8,8,4,11,6],["t","B",25,8,24,4,21,6],["sep"],["r","H",6,8,20,1]]}
},
"accessories":{
"nenhum":{},
"cachecol":{"color":"#e8303a","front":[["r","H",9,20,14,3],["r","H",19,22,3,6],["sep"],["x","W",[[11,21],[14,21],[17,21],[20,23],[20,26]]],["x","W",[[11,20],[14,20],[17,20],[20,20],[20,21],[19,23],[21,23],[19,26],[21,26]]],["x","H",[[19,28],[21,28]]],["x","G",[[20,22]]]]},
"capa_vampiro":{"color":"#2a1020","back":[["p","H",[[7,19],[25,19],[30,30],[2,30]]],["sep"],["p","R",[[9,21],[23,21],[27,29],[5,29]]]],"front":[["p","H",[[7,19],[11,24],[13,20]]],["p","H",[[25,19],[21,24],[19,20]]]]},
"asas_morcego":{"color":"#3a2a4a","back":[["p","H",[[11,21],[2,12],[3,17],[1,19],[4,21],[2,24],[8,26]]],["p","H",[[21,21],[30,12],[29,17],[31,19],[28,21],[30,24],[24,26]]]]},
"asas_anjo":{"color":"#f8f8ff","back":[["e","H",6,18,5,4],["e","H",4.5,22,4,3],["e","H",6,25,3.5,2.5],["e","H",26,18,5,4],["e","H",27.5,22,4,3],["e","H",26,25,3.5,2.5]]},
"espada":{"color":"#c8d0e0","front":[["r","H",26,11,2,13],["sep"],["r","G",24,23,6,2],["r","D",26,25,2,3],["x","G",[[26,28],[27,28]]],["l","W",26,11,26,21]]},
"pipoca":{"color":"#e8303a","front":[["e","Y",13,22,2.2,1.6],["e","Y",16,21,2.2,1.6],["e","Y",19,22,2.2,1.6],["e","Y",15,20,1.6,1.2],["p","H",[[11,23],[21,23],[20,30],[12,30]]],["sep"],["r","W",13,23,2,7],["r","W",17,23,2,7]]},
"controle_game":{"color":"#8a8aa0","front":[["e","H",11.5,26,3,2.6],["e","H",20.5,26,3,2.6],["r","H",11,24,10,4],["sep"],["x","D",[[10,26],[11,25],[11,26],[11,27],[12,26]]],["x","R",[[21,25]]],["x","C",[[22,26]]],["x","G",[[20,26]]],["x","W",[[14,25],[17,25]]],["x","D",[[14,26],[17,26]]],["x","G",[[20,26]]],["x","C",[[21,27]]]]},
"coracao":{"color":"#e8303a","front":[["e","H",14,24,2.2,2.2],["e","H",18,24,2.2,2.2],["t","H",12,24.5,20,24.5,16,29],["sep"],["x","W",[[13,23]]]]},
"aura_fogo":{"fx":"fogo"},
"aura_gelo":{"fx":"gelo"},
"estrelinhas":{"fx":"estrelas"},
"sangue_gotas":{"fx":"sangue"}
},
"decos":{
"holly":{"rows":["gg...gg","gGg.gGg",".gGrGg.","..rRr..","...r..."],"map":{"g":"#1e7a34","G":"#3cc850","r":"#a01828","R":"#ff5a5a"}},
"gotico":{"rows":["kkkkkk.","kbbbbkk","kbkkk..","kbk.k..","kbkk...","kk.....",".k....."],"map":{"k":"#1a1020","b":"band"}},
"neon":{"rows":["ccccc..","c......","c.mmm..","c.m....","c.m....",".......","......."],"map":{"c":"#3ae8ff","m":"#ff3ad0"}},
"sparkle":{"rows":["..w..","..w..","wwYww","..w..","..w.."],"map":{"w":"#ffffff","Y":"gold"}},
"rpg":{"rows":["kkkkkkk","kGGGGGk","kGyyyk.","kGykk..","kGyk...","kGk....","kkk...."],"map":{"k":"#1a1020","G":"#ffd23c","y":"#d08a1c"}},
"estrela":{"rows":["..y..",".yyy.","yyyyy",".y.y.","y...y"],"map":{"y":"gold"}}
},
"icons":{
"relogio":["..oooo..",".owwwwo.","owwawwwo","owwawwwo","owwaaawo","owwwwwwo",".owwwwo.","..oooo.."],
"calendario":[".o....o.","oooooooo","orrrrrro","owwwwwwo","owawawwo","owwwwwwo","owawwawo","oooooooo"],
"pessoas":["..oooo..",".oaaaao.",".oaaaao.","..oooo..",".oooooo.","oaaaaaao","oaaaaaao","oooooooo"],
"estrela":["...oo...","..oyyo..","ooyyyyoo","oyyyyyyo",".oyyyyo.",".oyyyyo.","oyyooyyo","ooo..ooo"]
}
};
const FIXED = Object.fromEntries([['K', '1a1020'], ['D', '2a2030'], ['W', 'ffffff'], ['B', 'ff8cb4'], ['N', 'd0507a'], ['G', 'ffd23c'], ['O', 'ff8c2a'],
  ['M', 'b8b8c8'], ['R', 'e8303a'], ['C', '7ae8ff'], ['Y', 'fff4b0'], ['V', '5a2890'], ['F', 'f8f8ff'], ['T', '1e7a34']].map(([k, v]) => [k, hx(v)]));
const SHADE_ROLES = 'PSAHMGORVFT';
const GLASS = hx('c8f0ff', 70);
export const SPECIES = Object.keys(AV.species), EXPRESSIONS = Object.keys(AV.expressions), HATS = Object.keys(AV.hats), ACCESSORIES = Object.keys(AV.accessories);
export const AV_FRAMES = ['nenhum', 'ouro_natal', 'sangue_terror', 'neon', 'pergaminho', 'estrelas'];
export const BG_STYLES = ['transparente', 'noite_estrelada', 'lua_sangue', 'aurora', 'cyber_grid', 'gradiente'];
export const FRAME_STYLES = ['cinema_classico', 'natal_ouro', 'terror_gotico', 'cyber_neon', 'anime_pop', 'rpg_pergaminho'];
export const SKY_FX = ['aurora', 'nuvens', 'galaxia'];

// ------------------------------------------------------------ avatar modular 32x32
function shade3(L) {
  const o = L.copy();
  for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) {
    const c = L.p[y][x]; if (!c) continue;
    if (!L.get(x, y - 1) || !L.get(x - 1, y)) o.p[y][x] = mix(c, SUN, 0.4);
    else if (!L.get(x, y + 1) || !L.get(x + 1, y) || !L.get(x, y + 2)) o.p[y][x] = mix(c, SHADE, 0.39);
  }
  return o;
}
function avRole(role, cols) { if (role in cols) return cols[role]; if (role === 'Q') return GLASS; return FIXED[role] || K; }
function avOps(char, ops, cols, dx = 0, dy = 0) {
  let gL = null, gRole = null;
  const flush = () => {
    if (gL) {
      let n = 0; for (const row of gL.p) for (const c of row) if (c) n++;
      let L = gL; if (SHADE_ROLES.includes(gRole) && n > 10) L = shade3(L);
      char.paste(L);
    }
    gL = null; gRole = null;
  };
  for (const op of ops) {
    const t = op[0];
    if (t === 'use') { flush(); avOps(char, AV.macros[op[1]], cols, dx, dy); continue; }
    if (t === 'sep') { flush(); continue; }
    const role = op[1], col = avRole(role, cols);
    let L;
    if ('ertp'.includes(t)) { if (!gL || gRole !== role) { flush(); gL = new Raster(char.w, char.h); gRole = role; } L = gL; }
    else { flush(); L = char; }
    if (t === 'e') L.ell(op[2] + dx, op[3] + dy, op[4], op[5], col);
    else if (t === 'r') L.rect(op[2] + dx, op[3] + dy, op[4], op[5], col);
    else if (t === 't') L.poly([[op[2] + dx, op[3] + dy], [op[4] + dx, op[5] + dy], [op[6] + dx, op[7] + dy]], col);
    else if (t === 'p') L.poly(op[2].map((p) => [p[0] + dx, p[1] + dy]), col);
    else if (t === 'x') { for (const p of op[2]) L.set(p[0] + dx, p[1] + dy, col); }
    else if (t === 'l') L.line(op[2] + dx, op[3] + dy, op[4] + dx, op[5] + dy, col);
    else if (t === 'o') {
      const cx = op[2] + dx, cy = op[3] + dy, rx = op[4], ry = op[5];
      for (let y = Math.floor(cy - ry) - 1; y < Math.floor(cy + ry) + 2; y++) for (let x = Math.floor(cx - rx) - 1; x < Math.floor(cx + rx) + 2; x++) {
        const a = ((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2;
        const b = ((x + 0.5 - cx) / Math.max(0.5, rx - 1)) ** 2 + ((y + 0.5 - cy) / Math.max(0.5, ry - 1)) ** 2;
        if (a <= 1 && b > 1) L.set(x, y, col);
      }
    }
  }
  flush();
}
function drawPat(r, name, x, y, cmap, fx = false, fy = false) {
  const d = AV.decos[name], rows = d.rows, ph = rows.length, pw = rows[0].length;
  for (let j = 0; j < ph; j++) for (let i = 0; i < pw; i++) {
    const ch = rows[fy ? ph - 1 - j : j][fx ? pw - 1 - i : i];
    if (ch === '.') continue;
    const v = d.map[ch]; r.set(x + i, y + j, v in cmap ? cmap[v] : hx(v));
  }
  return [pw, ph];
}
function avatarBg(r, style, bg) {
  if (style === 'noite_estrelada') {
    const base = bg ? hx(bg) : hx('1a1a3a');
    r.grad([dk(base, 0.55), base, mix(base, WHITE, 0.15)], 0, 32);
    for (const [x, y] of [[4, 5], [27, 4], [9, 2], [22, 9], [29, 15], [3, 18], [14, 3], [25, 22], [6, 27]]) r.set(x, y, (x + y) % 2 ? WHITE : hx('ffd23c'));
    for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) r.set(7 + dx, 10 + dy, dx === 0 && dy === 0 ? WHITE : hx('7ae8ff'));
  } else if (style === 'lua_sangue') {
    r.grad([hx('0e0408'), hx('2a0a10'), hx('5a1018')], 0, 32);
    for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) { const d = dist(x + 0.5, y + 0.5, 25.5, 7.5); if (d > 4.5 && d < 8 && (x + y) % 2 === 0) r.set(x, y, mix(r.get(x, y), hx('e8303a'), 0.35)); }
    r.ell(25.5, 7.5, 4.2, 4.2, hx('e8303a')); r.set(24, 6, hx('a01828')); r.set(27, 8, hx('a01828')); r.set(23, 5, hx('ff7070'));
  } else if (style === 'aurora') {
    r.grad([hx('0e0e2a'), hx('1a1a3a'), hx('1a2a4a')], 0, 32);
    for (let x = 0; x < 32; x++) {
      const y0 = 6 + R(2.5 * Math.sin(x / 4));
      for (let k = 0; k < 7; k++) {
        const col = k < 3 ? hx('3cffa0') : k < 5 ? hx('7ae8ff') : hx('a050e0');
        if (k < 3 || (x + k) % 2 === 0) r.set(x, y0 + k, mix(r.get(x, y0 + k), col, 0.6 - k * 0.07));
      }
    }
    for (const [x, y] of [[3, 2], [28, 3], [20, 1], [9, 24], [26, 26]]) r.set(x, y, WHITE);
  } else if (style === 'cyber_grid') {
    r.grad([hx('1a0630'), hx('3a0a5a'), hx('7a1a7a')], 0, 20); r.rect(0, 20, 32, 12, hx('140a28'));
    for (let y = 12; y < 20; y++) {
      if (y === 15 || y === 17 || y === 19) continue;
      for (let x = 0; x < 32; x++) if (dist(x + 0.5, y + 0.5, 16, 20) <= 7.5) r.set(x, y, mix(hx('ffd23c'), hx('ff3ad0'), (y - 12) / 8));
    }
    r.rect(0, 20, 32, 1, hx('ff3ad0'));
    for (const y of [22, 25, 29]) r.rect(0, y, 32, 1, mix(hx('140a28'), hx('3ae8ff'), 0.55));
    for (let k = 0; k < 9; k++) r.line(16, 20, 16 + (k - 4) * 9, 31, mix(hx('140a28'), hx('3ae8ff'), 0.55));
  } else if (style === 'gradiente') {
    const base = bg ? hx(bg) : hx('5a2c4a');
    r.grad([mix(base, WHITE, 0.25), base, dk(base, 0.6)], 0, 32);
  }
}
function avatarFrame(r, style) {
  const pal = { ouro_natal: ['ffd23c', 'd08a1c'], sangue_terror: ['a01828', '5a1018'], neon: ['ff3ad0', '3ae8ff'], pergaminho: ['e8d4a8', 'a07a48'], estrelas: ['3a3a7a', '1a1a3a'] }[style];
  if (!pal) return;
  const a = hx(pal[0]), b = hx(pal[1]);
  r.frame(0, 0, 32, 32, K); r.frame(1, 1, 30, 30, a); r.frame(2, 2, 28, 28, b);
  if (style === 'ouro_natal') { drawPat(r, 'holly', 1, 1, {}); drawPat(r, 'holly', 24, 1, {}, true); for (const x of [10, 21]) r.set(x, 1, WHITE); }
  else if (style === 'sangue_terror') { for (const [x, n] of [[5, 3], [11, 2], [19, 4], [26, 2]]) { r.rect(x, 3, 1, n, hx('a01828')); r.set(x, 3 + n, hx('e8303a')); } }
  else if (style === 'neon') {
    for (let i = 4; i < 28; i += 2) { r.set(i, 3, mix(b, K, 0.4)); r.set(3, i, mix(b, K, 0.4)); }
    for (const [x, y] of [[0, 0], [31, 0], [0, 31], [31, 31], [1, 1], [30, 1], [1, 30], [30, 30]]) r.set(x, y, K);
  } else if (style === 'estrelas') { for (const [x, y] of [[8, 1], [16, 1], [24, 1], [1, 12], [30, 20], [8, 30], [24, 30], [30, 8], [1, 24]]) r.set(x, y, hx('ffd23c')); }
  else if (style === 'pergaminho') { for (const [x, y] of [[1, 1], [30, 1], [1, 30], [30, 30], [2, 1], [1, 2], [29, 1], [30, 2], [1, 29], [2, 30], [29, 30], [30, 29]]) r.set(x, y, hx('ffd23c')); }
}
function aura(char, kind) {
  const g = new Raster(char.w, char.h);
  const [c1, c2, c3] = kind === 'fogo' ? [hx('ffd23c'), hx('ff8c2a'), hx('e8303a')] : [hx('ffffff'), hx('7ae8ff'), hx('3c8cff')];
  for (let y = 0; y < char.h; y++) for (let x = 0; x < char.w; x++) {
    if (char.p[y][x]) continue;
    let d = 9;
    for (let j = -3; j < 4; j++) for (let i = -3; i < 4; i++) if (char.get(x + i, y + j)) d = Math.min(d, Math.abs(i) + Math.abs(j));
    if (d === 1) g.p[y][x] = c1; else if (d === 2 && (x + y * 3) % 4 !== 0) g.p[y][x] = c2; else if (d === 3 && (x * 5 + y) % 3 === 0) g.p[y][x] = c3;
  }
  return g;
}
/** Avatar / figurinha modular 32x32 por camadas (species + expression + hat + accessory + colors + frame + bgStyle). */
// Luz creme no topo esquerdo, violeta no verso. Mantém o contorno externo escuro.
const SUN = hx('fff3c4'), SHADE = hx('362460');
function portraitLight(layer) {
  const out = layer.copy(), n = layer.w;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const c = layer.get(x, y);
    if (!c) continue;
    const u = layer.get(x, y - 1), l = layer.get(x - 1, y);
    const d = layer.get(x, y + 1), r = layer.get(x + 1, y);
    if (eq(c, K)) {
      if (l && d && r && u && !eq(d, K) && !eq(r, K)) out.set(x, y, mix(K, d, 0.24));
      continue;
    }
    if (Math.max(c[0], c[1], c[2]) < 72 || eq(c, WHITE)) continue;
    const light = (x + 2 * y) / n;
    if (eq(u, K) || (eq(l, K) && light < 1.5)) out.set(x, y, mix(c, SUN, light < 1 ? 0.34 : 0.16));
    else if (eq(d, K) || eq(r, K)) out.set(x, y, mix(c, SHADE, 0.34));
    else if (light < .82) out.set(x, y, mix(c, SUN, .24));
    else if (light < 1) out.set(x, y, mix(c, SUN, 0.12));
    else if (x >= 22 && eq(r, c) && eq(u, c)) out.set(x, y, mix(c, SHADE, .16));
    else if (light > 1.95) out.set(x, y, mix(c, SHADE, 0.21));
    else if (light > 1.72 && eq(u, c) && eq(l, c) && BAYER[y & 1][x & 1] === 0) out.set(x, y, mix(c, SHADE, 0.14));
  }
  return out;
}

// Reconstrói diagonais por vizinhos ortogonais sem interpolar a paleta.
function portraitSize(src, size) {
  if (size !== 48 && size !== 64) return src;
  const out = new Raster(size, size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = Math.floor((x + .5) * 64 / size), j = Math.floor((y + .5) * 64 / size);
    const a = i >> 1, b = j >> 1, dx = i % 2 ? 1 : -1, dy = j % 2 ? 1 : -1;
    const u = src.get(a + dx, b), v = src.get(a, b + dy);
    const corner = eq(u, v) && !eq(u, src.get(a - dx, b)) && !eq(u, src.get(a, b - dy));
    out.set(x, y, corner ? u : src.get(a, b));
  }
  return out;
}
export function renderAvatar(rec) {
  const spn = AV.species[rec.species] ? rec.species : 'gato', sp = AV.species[spn];
  const hat = AV.hats[rec.hat || 'nenhum'] || AV.hats.nenhum;
  const acc = AV.accessories[rec.accessory || 'nenhum'] || {};
  const exn = rec.expression || sp.expr || 'feliz';
  const ex = AV.expressions[exn] || AV.expressions.feliz;
  const uc = rec.colors || {}, dc = sp.colors;
  const cols = { P: hx(uc.primary || dc.primary), S: hx(uc.secondary || dc.secondary), A: hx(uc.accent || dc.accent), E: hx(uc.eyes || dc.eyes), H: hx(uc.hat || hat.color || '#e8303a') };
  const cacc = { ...cols, H: hx(uc.accessory || acc.color || '#e8303a') };
  const out = new Raster(32, 32);
  avatarBg(out, rec.bgStyle || 'transparente', uc.bg);
  avatarFrame(out, rec.frame || 'nenhum');
  let char = new Raster(32, 32);
  const [fx, fy] = sp.face || [0, 0], hy = sp.hatY || 0;
  avOps(char, acc.back || [], cacc);
  avOps(char, sp.ops, cols);
  avOps(char, ex.eyes || [], cols, fx, fy);
  if (!sp.nomouth) avOps(char, ex.mouth || [], cols, fx, fy);
  avOps(char, ex.extra || [], cols, fx, fy);
  avOps(char, sp.over || [], cols);
  avOps(char, hat.ops || [], cols, 0, hy);
  avOps(char, acc.front || [], cacc);
  char = outline(char);
  const f = acc.fx;
  if (f === 'fogo' || f === 'gelo') out.paste(aura(char, f));
  out.paste(portraitLight(char));
  if (f === 'estrelas') {
    [[3, 4], [28, 7], [4, 25], [27, 26], [25, 2], [5, 13]].forEach(([x, y], k) => {
      const ac = k % 2 === 0 ? hx('ffd23c') : hx('7ae8ff');
      for (const [dx, dy] of N4) out.set(x + dx, y + dy, ac);
      out.set(x, y, WHITE);
    });
  } else if (f === 'sangue') {
    for (const [x, y] of [[13, 19], [13, 20], [13, 21], [18, 19], [18, 20], [6, 3], [6, 4], [25, 3]]) out.set(x + fx, y + (y > 10 ? fy : 0), hx('e8303a'));
    for (const [x, y] of [[13, 22], [18, 21], [6, 5]]) out.set(x + fx, y + (y > 10 ? fy : 0), hx('a01828'));
  }
  return portraitSize(out, rec.size);
}
export function renderSpriteGrid(rec) { return rec.mode === 'modular' ? renderAvatar(rec) : renderSpriteGridV1(rec); }

// ------------------------------------------------------------ pixelizer v2 (median-cut adaptativo)
function medianCut(cols, k) {
  let boxes = [cols];
  while (boxes.length < k) {
    let best = 0, bi = -1, bch = 0;
    boxes.forEach((b, i) => {
      if (b.length < 2) return;
      for (let ch = 0; ch < 3; ch++) {
        let mn = 255, mx = 0;
        for (const c of b) { const v = c[ch]; if (v < mn) mn = v; if (v > mx) mx = v; }
        if (mx - mn > best) { best = mx - mn; bi = i; bch = ch; }
      }
    });
    if (bi < 0) break;
    const b = boxes[bi].slice().sort((p, q) => p[bch] - q[bch]), m = Math.floor(b.length / 2);
    boxes.splice(bi, 1, b.slice(0, m), b.slice(m));
  }
  return boxes.map((b) => { let s0 = 0, s1 = 0, s2 = 0; for (const c of b) { s0 += c[0]; s1 += c[1]; s2 += c[2]; } const n = b.length; return [R(s0 / n), R(s1 / n), R(s2 / n), 255]; });
}
const clamp8 = (v) => (v < 0 ? 0 : v > 255 ? 255 : v);
/** Pixelizer v2: média, contraste/saturação/nitidez, vinheta e paleta adaptativa Median-Cut (paletteMode 'adaptive') ou do tema ('theme'). */
export function pixelizeImage(img, opts = {}, th = null) {
  const src = rasterFromImage(img);
  th = th || themeOf(opts);
  const W = parseInt(opts.width || 160, 10), H = parseInt(opts.height || 90, 10);
  const lvl = parseInt(opts.revealLevel || opts.revelar || 5, 10) || 5, f = REVEAL[lvl] || 1;
  const gw = Math.max(2, R(W * f)), gh = Math.max(2, R(H * f));
  const mode = opts.paletteMode || 'adaptive';
  const sa = src.w / src.h, ta = W / H;
  let cw, ch, ox, oy;
  if (sa > ta) { cw = src.h * ta; ch = src.h; ox = (src.w - cw) / 2; oy = 0; } else { cw = src.w; ch = src.w / ta; ox = 0; oy = (src.h - ch) / 2; }
  const avg = (opts.sampling || 'average') === 'average';
  const con = opts.contrast != null ? +opts.contrast : 1.12, sat = opts.saturation != null ? +opts.saturation : 1.15, shp = opts.sharpen != null ? +opts.sharpen : 0.4;
  const vig = +opts.vignette || 0, dark = +opts.darken || 0, tint = opts.tint ? hx(opts.tint) : null, ts = +opts.tintStrength || 0;
  const g = [];
  for (let y = 0; y < gh; y++) {
    const row = [];
    for (let x = 0; x < gw; x++) {
      let c;
      if (avg) {
        let a0 = 0, a1 = 0, a2 = 0, n = 0;
        for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) {
          const s = src.get(ox + ((x + (i + 0.5) / 3) * cw) / gw, oy + ((y + (j + 0.5) / 3) * ch) / gh);
          if (s) { a0 += s[0]; a1 += s[1]; a2 += s[2]; n++; }
        }
        n = Math.max(1, n); c = [a0 / n, a1 / n, a2 / n];
      } else { const s = src.get(ox + ((x + 0.5) * cw) / gw, oy + ((y + 0.5) * ch) / gh) || K; c = [s[0], s[1], s[2]]; }
      c = c.map((v) => (v - 128) * con + 128);
      const L = 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
      row.push(c.map((v) => L + (v - L) * sat));
    }
    g.push(row);
  }
  const q = [];
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
    let c = g[y][x];
    const nb = [g[Math.max(0, y - 1)][x], g[Math.min(gh - 1, y + 1)][x], g[y][Math.max(0, x - 1)], g[y][Math.min(gw - 1, x + 1)]];
    c = [0, 1, 2].map((k) => c[k] + shp * (c[k] - (nb[0][k] + nb[1][k] + nb[2][k] + nb[3][k]) / 4));
    c = c.map((v) => v * (1 - dark));
    if (tint) c = [0, 1, 2].map((k) => c[k] + (tint[k] - c[k]) * ts);
    if (vig > 0) {
      const dx = (x + 0.5) / gw - 0.5, dy = (y + 0.5) / gh - 0.5;
      const d = Math.sqrt(dx * dx * 4 + dy * dy * 4) / 1.4142, m = 1 - (vig * Math.max(0, d - 0.35)) / 0.65;
      c = c.map((v) => v * m);
    }
    q.push([clamp8(R(c[0])), clamp8(R(c[1])), clamp8(R(c[2])), 255]);
  }
  let pal;
  if (mode === 'theme') pal = buildPalette(opts, th);
  else { pal = medianCut(q.slice(), Math.max(2, parseInt(opts.paletteSize || 24, 10) || 24)).concat([K]); for (const hc of opts.palette || []) pal.push(hx(hc)); }
  const ds = opts.ditherStrength != null ? +opts.ditherStrength : mode !== 'theme' ? 20 : 32;
  const dither = opts.dither !== false;
  const og = new Raster(gw, gh);
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
    let c = q[y * gw + x];
    if (dither) { const b = ((BAYER[y % 2][x % 2] + 0.5) / 4 - 0.5) * ds; c = [c[0] + b, c[1] + b, c[2] + b, 255]; }
    og.p[y][x] = nearest(c, pal);
  }
  if (gw === W && gh === H) return og;
  const o = new Raster(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) o.p[y][x] = og.p[Math.floor((y * gh) / H)][Math.floor((x * gw) / W)];
  return o;
}
function vignette(r, strength, col) {
  for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) {
    const c = r.p[y][x]; if (!c) continue;
    const dx = (x + 0.5) / r.w - 0.5, dy = (y + 0.5) / r.h - 0.5;
    const d = Math.sqrt(dx * dx * 4 + dy * dy * 4) / 1.4142, t = (strength * Math.max(0, d - 0.45)) / 0.55;
    const m = Math.floor(t * 3 + (BAYER[y % 2][x % 2] + 0.5) / 4) * 0.2;
    if (m > 0) r.p[y][x] = mix(c, col, Math.min(0.6, m));
  }
  return r;
}

// ------------------------------------------------------------ cenas v2 (3 planos de profundidade)
SILHOUETTES.push('montanhas_nevadas', 'skyline', 'cidade_cyber', 'castelo_gotico', 'floresta_pinheiros', 'templo_japones', 'torii', 'cerejeiras',
  'oceano', 'masmorra', 'espaco', 'estrada_farois', 'cabana_luzes', 'mansao_assombrada', 'portal_magico', 'cemiterio', 'sala_cinema', 'dragao', 'morcegos', 'passaros');
CELESTIALS.push('lua_cheia', 'sol_poente', 'eclipse', 'planetas');
WEATHERS.push('petalas', 'vagalumes', 'neon_rain', 'neblina');
SCENE_SPEC.skyFx = ['enumlist', SKY_FX, 3];
SCENE_SPEC.silhouettes = ['enumlist', SILHOUETTES, 8];
const ALIAS_SIL = { cidade: 'skyline', castelo: 'castelo_gotico', floresta: 'floresta_pinheiros', estrada: 'estrada_farois', cabana: 'cabana_luzes', corvos: 'passaros', lapides: 'cemiterio' };
const ORDER_FAR = ['montanhas', 'montanhas_nevadas', 'skyline', 'cidade_cyber', 'castelo_gotico', 'templo_japones'];
const ORDER_MID = ['floresta_pinheiros', 'cabana_luzes', 'mansao_assombrada', 'portal_magico', 'torii', 'cerejeiras', 'cemiterio', 'espantalho', 'arvore_morta'];
const ORDER_FRONT = ['milharal', 'olhos'];
const ORDER_FLY = ['passaros', 'morcegos', 'dragao'];
Object.assign(DEFAULT_SCENES, {
  natal: { skyFx: ['aurora'], celestial: { type: 'lua_cheia', x: 0.2, y: 0.22 }, weather: 'neve', intensity: 0.6, silhouettes: ['montanhas_nevadas', 'floresta_pinheiros', 'cabana_luzes'] },
  terror: { skyFx: ['nuvens'], celestial: { type: 'lua_sangue', x: 0.74, y: 0.22 }, weather: 'neblina', intensity: 0.6, silhouettes: ['mansao_assombrada', 'cemiterio', 'arvore_morta', 'morcegos'] },
  neutro: { skyFx: ['nuvens'], celestial: { type: 'lua_cheia', x: 0.8, y: 0.2 }, weather: 'estrelas', intensity: 0.7, silhouettes: ['skyline'] },
});
export const STYLE_SCENES = {
  cyber_neon: { sky: ['#0a0618', '#1a0a3a', '#3a0a5a', '#5a1a6a'], ground: '#140a28', celestial: { type: 'lua_cheia', x: 0.8, y: 0.16 }, weather: 'neon_rain', intensity: 0.6, silhouettes: ['cidade_cyber'] },
  anime_pop: { sky: ['#3a2a6a', '#7a4a8a', '#e07aa0', '#ffc0a0'], ground: '#5a3a5a', celestial: { type: 'sol_poente', x: 0.68, y: 0.6 }, skyFx: ['nuvens'], weather: 'petalas', intensity: 0.6, silhouettes: ['templo_japones', 'torii', 'cerejeiras'] },
  rpg_pergaminho: { sky: ['#1a1a3a', '#3a3a6a', '#6a5a8a', '#a07a8a'], ground: '#2a3a2a', celestial: { type: 'lua_cheia', x: 0.18, y: 0.2 }, skyFx: ['nuvens'], weather: 'vaga_lumes', intensity: 0.6, silhouettes: ['montanhas', 'castelo_gotico', 'floresta_pinheiros', 'dragao'] },
};
function drawCelestial(r, cel, w, h, hz, th, sky) {
  const ct = cel.type || 'nenhum';
  if (ct === 'nenhum') return;
  let cx = R((cel.x != null ? +cel.x : 0.75) * w), cy = R((cel.y != null ? +cel.y : 0.25) * h);
  const base = Math.min(w, h * 1.6);
  let rad = parseInt(cel.size || 0, 10) || 0;
  if (['lua', 'lua_sangue', 'lua_crescente', 'sol', 'lua_cheia', 'eclipse'].includes(ct)) {
    rad = rad || Math.max(3, R(base * (ct === 'lua_cheia' ? 0.085 : 0.07)));
    const pp = { lua: ['fff0b0', 'e0d090'], lua_crescente: ['fff0b0', 'e0d090'], lua_cheia: ['fff0b0', 'e0d090'], eclipse: ['ffe8a0', 'ff8c2a'], lua_sangue: ['e8303a', 'a01828'], sol: ['ffd23c', 'ff8c2a'] }[ct];
    const col = hx(pp[0]), crat = hx(pp[1]);
    for (let rr = rad + 1; rr < rad + 5; rr++) for (let a = 0; a < 360; a += 4) {
      const x = R(cx + rr * Math.cos(RAD(a))), y = R(cy + rr * Math.sin(RAD(a))), b = r.get(x, y);
      if (b && (x + y) % 2 === 0) r.set(x, y, mix(b, col, 0.32 - (rr - rad) * 0.05));
    }
    const M = new Raster(w, h);
    if (ct === 'eclipse') {
      M.ell(cx + 0.5, cy + 0.5, rad + 1.5, rad + 1.5, col); M.ell(cx + 0.5, cy + 0.5, rad, rad, hx('140a14'));
      for (let a = 0; a < 360; a += 30) r.line(R(cx + (rad + 3) * Math.cos(RAD(a))), R(cy + (rad + 3) * Math.sin(RAD(a))), R(cx + (rad + 6) * Math.cos(RAD(a))), R(cy + (rad + 6) * Math.sin(RAD(a))), mix(col, sky[0], 0.4));
      r.paste(outline(M)); return;
    }
    M.ell(cx + 0.5, cy + 0.5, rad, rad, col);
    if (ct === 'sol') for (let a = 0; a < 360; a += 45)
      M.line(R(cx + (rad + 2) * Math.cos(RAD(a))), R(cy + (rad + 2) * Math.sin(RAD(a))), R(cx + (rad + 4) * Math.cos(RAD(a))), R(cy + (rad + 4) * Math.sin(RAD(a))), col);
    const lite = mix(col, WHITE, 0.45), shad = dk(col, 0.82);
    for (let y = 0; y < M.h; y++) for (let x = 0; x < M.w; x++) if (eq(M.p[y][x], col)) {
      const d = dist(x + 0.5, y + 0.5, cx + 0.5, cy + 0.5);
      if (d > rad - 1.5 && (x - cx) + (y - cy) > 0) M.p[y][x] = shad;
      else if (d > rad - 1.5 && (x - cx) + (y - cy) < -rad * 0.6) M.p[y][x] = lite;
    }
    if (ct !== 'sol') {
      const cr = ct === 'lua_cheia' ? [[-0.35, -0.3, 0.22], [0.35, 0.3, 0.17], [-0.1, 0.45, 0.13], [0.4, -0.38, 0.11], [-0.5, 0.2, 0.1]] : [[-0.3, -0.25, 0.22], [0.35, 0.3, 0.16]];
      for (const [ax, ay, ar] of cr) {
        const rr = Math.max(1, rad * ar);
        M.ell(cx + 0.5 + ax * rad, cy + 0.5 + ay * rad, rr, rr, crat);
        M.set(Math.floor(cx + 0.5 + ax * rad - rr * 0.5), Math.floor(cy + 0.5 + ay * rad - rr * 0.5), dk(crat, 0.85));
      }
    }
    if (ct === 'lua_crescente') carve(M, cx + rad * 0.55 + 0.5, cy - rad * 0.3 + 0.5, rad * 0.9);
    r.paste(outline(M));
  } else if (ct === 'sol_poente') {
    rad = rad || Math.max(6, R(base * 0.16)); cy = hz - R(rad * 0.35);
    for (let y = 0; y < hz; y++) for (let x = 0; x < w; x++) {
      const d = dist(x + 0.5, y + 0.5, cx + 0.5, cy + 0.5);
      if (d < rad * 2.8 && ((x + y) % 2 === 0 || d < rad * 1.6)) r.set(x, y, mix(r.get(x, y), hx('ff8c5a'), 0.3 * (1 - d / (rad * 2.8))));
    }
    for (let y = cy - rad; y < Math.min(hz, cy + rad + 1); y++) {
      if (y > cy && (hz - y) % 4 === 1) continue;
      const colr = mix(hx('fff080'), hx('ff5a6a'), (y - (cy - rad)) / (2 * rad));
      for (let x = cx - rad - 1; x < cx + rad + 2; x++) if (dist(x + 0.5, y + 0.5, cx + 0.5, cy + 0.5) <= rad) r.set(x, y, colr);
    }
  } else if (ct === 'planetas') {
    rad = rad || Math.max(5, R(base * 0.11));
    const ring = (front) => {
      for (let a = 0; a < 360; a += 2) {
        const x = R(cx + rad * 1.9 * Math.cos(RAD(a))), y = R(cy + rad * 0.45 * Math.sin(RAD(a)));
        if ((y >= cy) === front) { r.set(x, y, hx('d8b8ff')); r.set(x, y + 1, hx('a080d0')); }
      }
    };
    ring(false);
    const P = new Raster(w, h), bands = [hx('e8a060'), hx('c87040'), hx('f0c080')];
    for (let y = cy - rad - 1; y < cy + rad + 2; y++) for (let x = cx - rad - 1; x < cx + rad + 2; x++) {
      if (dist(x + 0.5, y + 0.5, cx + 0.5, cy + 0.5) <= rad) {
        let c = bands[Math.floor((y - cy + rad) / 2) % 3];
        if (x - cx > rad * 0.35) c = dk(c, 0.75); else if (x - cx < -rad * 0.5) c = mix(c, WHITE, 0.25);
        P.set(x, y, c);
      }
    }
    r.paste(outline(P)); ring(true);
    const m = new Raster(w, h); m.ell(cx - rad * 2.2, cy - rad * 0.9, Math.max(1.5, rad * 0.3), Math.max(1.5, rad * 0.3), hx('b8b8c8')); r.paste(outline(bevel(m)));
  }
}
function fxAurora(r, w, hz, seed) {
  const cols = [hx('3cffa0'), hx('7ae8ff'), hx('a050e0')], band = Math.max(4, R(hz * 0.35));
  for (let x = 0; x < w; x++) {
    const y0 = R(hz * 0.12 + hz * 0.1 * Math.sin(x / 9 + seed) + hz * 0.05 * Math.sin(x / 3.7));
    const streak = 0.6 + 0.4 * Math.sin(x * 1.3 + seed);
    for (let k = 0; k < band; k++) {
      const y = y0 + k; if (y < 0 || y >= hz) continue;
      const t = k / band; if (t > 0.5 && (x + y) % 2) continue;
      const col = t < 0.4 ? cols[0] : t < 0.75 ? cols[1] : cols[2];
      r.set(x, y, mix(r.get(x, y), col, (1 - t) * 0.55 * streak));
    }
  }
}
function fxGalaxia(r, w, hz, seed) {
  const x0 = 0, y0 = hz * 0.15, x1 = w, y1 = hz * 0.75, ln = Math.sqrt((x1 - x0) ** 2 + (y1 - y0) ** 2), bw = hz * 0.2;
  for (let y = 0; y < hz; y++) for (let x = 0; x < w; x++) {
    const d = Math.abs((y1 - y0) * x - (x1 - x0) * y + x1 * y0 - y1 * x0) / ln;
    if (d < bw) {
      const t = d / bw, v = rnd(seed, x * 13 + y * 7);
      const col = v > 0.7 ? hx('ff8cc8') : v > 0.3 ? hx('a050e0') : hx('5a7aff');
      if ((x + y) % 2 === 0 || t < 0.35) r.set(x, y, mix(r.get(x, y), col, (1 - t) * 0.45));
      if (v > 0.985) r.set(x, y, WHITE);
    }
  }
}
function fxNuvens(r, w, h, hz, seed, s) {
  for (let k = 0; k < 3 + Math.floor(w / 60); k++) {
    const cx = R(w * rnd(seed, k + 300)), cy = R(hz * (0.15 + 0.45 * rnd(seed, k + 310))), sz = (5 + 6 * rnd(seed, k + 320)) * s;
    const bw = R(sz * 4) + 4, bh = R(sz * 1.6) + 4, C = new Raster(bw, bh);
    const under = r.get(Math.min(w - 1, Math.max(0, cx)), Math.min(hz - 1, Math.max(0, cy))) || WHITE, base = mix(under, WHITE, 0.2);
    for (const [dx, dy, rr] of [[0, 0, 1.0], [-1.2, 0.25, 0.7], [1.2, 0.2, 0.75], [-0.5, -0.35, 0.65], [0.6, -0.3, 0.6]]) C.ell(bw / 2 + dx * sz, bh / 2 + dy * sz, rr * sz * 1.1, rr * sz * 0.6, base);
    const cut = bh / 2 + sz * 0.35;
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
      if (!C.p[y][x]) continue;
      if (y > cut) C.p[y][x] = null; else if (!C.get(x, y - 1)) C.p[y][x] = mix(base, WHITE, 0.3); else if (y > cut - 2) C.p[y][x] = mix(base, under, 0.45);
    }
    r.paste(C, cx - Math.floor(bw / 2), cy - Math.floor(bh / 2));
  }
}
function elMontanhas(L, lights, c, snowy) {
  const { w, h, hz, seed } = c; snowy = snowy || c.th.name === 'natal';
  [[0.28, 0.04, 0.35], [0.19, 0.0, 0.0]].forEach(([amp, off, tone], layer) => {
    const col = mix(c.sc, c.low, tone), pts = [[0, hz + 1]], n = 7;
    for (let k = 0; k <= n; k++) { const x = (k * w) / n; pts.push([x - w / (2 * n), hz - h * (0.05 + off)]); pts.push([x, hz - h * (off + amp * (0.45 + 0.55 * rnd(seed, k + layer * 20)))]); }
    pts.push([w, hz + 1]);
    const M = new Raster(w, h); M.poly(pts, col);
    const tops = [];
    for (let x = 0; x < w; x++) { let ty = null; for (let y = 0; y < h; y++) if (M.p[y][x]) { ty = y; break; } tops.push(ty); }
    for (let x = 0; x < w; x++) {
      const ty = tops[x]; if (ty === null) continue;
      const nx = x + 1 < w && tops[x + 1] !== null ? tops[x + 1] : ty;
      if (nx > ty) for (let y = ty; y < Math.min(h, hz + 1); y++) if (M.p[y][x] && (x + y) % 2 === 0) M.p[y][x] = dk(col, 0.82);
      if (snowy && ty < hz - h * 0.15) {
        const depth = 2 + ((x * 7 + layer) % 3) + R((hz - h * 0.15 - ty) * 0.5);
        for (let y = ty; y < Math.min(hz, ty + depth); y++) M.p[y][x] = y < ty + depth - 1 || (x + y) % 2 ? WHITE : mix(WHITE, col, 0.4);
      }
    }
    L.paste(M);
  });
}
function elSkyline(L, lights, c) {
  const { w, h, hz, seed, sc } = c; let x = 0, i = 0;
  while (x < w) {
    const bw = 7 + Math.floor(rnd(seed, i + 3) * 11), bh = R(h * (0.12 + 0.32 * rnd(seed, i + 23)));
    L.rect(x, hz - bh, bw, bh + 1, sc); L.rect(x, hz - bh, bw, 1, mix(sc, c.low, 0.35));
    if (rnd(seed, i + 43) > 0.6) { L.rect(x + Math.floor(bw / 2), hz - bh - 4, 1, 4, sc); lights.push([x + Math.floor(bw / 2), hz - bh - 5, hx('e8303a')]); }
    else if (rnd(seed, i + 53) > 0.6) L.rect(x + 2, hz - bh - 3, 4, 3, sc);
    for (let wy = hz - bh + 3; wy < hz - 2; wy += 3) for (let wx = x + 2; wx < x + bw - 2; wx += 3) if (rnd(seed, wx * 7 + wy * 3) > 0.5) lights.push([wx, wy, (wx + wy) % 3 ? c.th.gold : hx('7ae8ff')]);
    x += bw + 1; i++;
  }
}
function elCyber(L, lights, c) {
  const { w, h, hz, seed } = c, bc = mix(hx('120820'), c.low, 0.12), neon = [hx('ff3ad0'), hx('3ae8ff'), hx('ffe84a'), hx('7aff6a')];
  let x = 0, i = 0;
  while (x < w) {
    const bw = 8 + Math.floor(rnd(seed, i + 5) * 12), bh = R(h * (0.2 + 0.45 * rnd(seed, i + 15)));
    L.rect(x, hz - bh, bw, bh + 1, bc); L.rect(x, hz - bh, bw, 1, mix(bc, hx('ff3ad0'), 0.35));
    for (let wy = hz - bh + 2; wy < hz - 1; wy += 2) for (let wx = x + 1; wx < x + bw - 1; wx += 2) if (rnd(seed, wx * 5 + wy * 11) > 0.6) lights.push([wx, wy, Math.floor(wx / 2) % 2 ? hx('3ae8ff') : hx('ff3ad0')]);
    if (rnd(seed, i + 35) > 0.45 && bh > 12) {
      const col = neon[i % 4], sx = x + 1 + (i % 2) * (bw - 4), sy = hz - bh + 3, sh = Math.min(bh - 6, 6 + (i % 7));
      for (let yy = sy; yy < sy + sh; yy++) { lights.push([sx, yy, col], [sx + 1, yy, mix(col, WHITE, 0.4)], [yy % 2 === 0 ? sx - 1 : sx + 2, yy, dk(col, 0.45)]); }
    }
    x += bw + 1; i++;
  }
  const bx = R(w * 0.52), by = R(hz - h * 0.42);
  L.rect(bx + 8, by + 8, 2, hz - by - 8, bc);
  for (let yy = by; yy < by + 8; yy++) for (let xx = bx; xx < bx + 18; xx++) {
    if (yy === by || yy === by + 7 || xx === bx || xx === bx + 17) lights.push([xx, yy, hx('ff3ad0')]);
    else if ((xx * 3 + yy * 5) % 7 < 3) lights.push([xx, yy, hx('3ae8ff')]); else lights.push([xx, yy, hx('1a0a3a')]);
  }
}
function elCastelo(L, lights, c) {
  const { w, h, hz, sc } = c, gold = c.th.gold, cx = R(w * 0.62), bw = R(w * 0.26), bh = R(h * 0.2), hb = Math.floor(bw / 2), q = Math.floor(bw / 4);
  L.rect(cx - hb, hz - bh, bw, bh + 1, sc);
  for (let k = cx - hb; k < cx + hb; k += 3) L.rect(k, hz - bh - 2, 2, 2, sc);
  for (const [tx, tH, tw] of [[cx - hb - 4, R(bh * 1.7), 6], [cx + hb - 2, R(bh * 1.5), 6], [cx - 3, R(bh * 2.3), 7], [cx - q - 2, R(bh * 1.3), 4], [cx + q, R(bh * 1.25), 4]]) {
    L.rect(tx, hz - tH, tw, tH + 1, sc); L.tri(tx + (tw - 1) / 2, hz - tH - tw * 2, tw * 2, sc, 0.25);
    const wx = tx + Math.floor(tw / 2), wy = hz - tH + 4; lights.push([wx, wy, gold], [wx, wy + 1, gold]);
  }
  for (let k = cx - hb + 3; k < cx + hb - 2; k += 4) lights.push([k, hz - bh + 5, gold], [k, hz - bh + 6, gold]);
  lights.push([cx, hz - R(bh * 2.3) - 15, hx('e8303a')]);
}
function elFloresta(L, lights, c) {
  const { w, h, hz, seed, sc } = c, natal = c.th.name === 'natal';
  [[0.75, -1], [1.0, 2]].forEach(([f, off], row) => {
    const n = Math.max(3, R(w / (row === 0 ? 9 : 13))), col = row === 0 ? mix(sc, c.low, 0.3) : sc, lite = mix(col, c.low, 0.25);
    for (let i = 0; i < n; i++) {
      const x = ((i + 0.5) * w) / n + (rnd(seed, i + row * 50) - 0.5) * 7, ht = h * (0.13 + 0.15 * rnd(seed, i + 10 + row * 50)) * f, base = hz + off;
      const bx0 = Math.floor(x - ht * 0.6) - 2, by0 = Math.floor(base - ht) - 2, T = new Raster(R(ht * 1.2) + 6, R(ht) + 6), lx = x - bx0;
      for (let tier = 0; tier < 3; tier++) T.tri(lx, base - ht + (tier * ht) / 4 - by0, ht / 2.2, col, 0.55);
      T.rect(R(lx) - 1, base - 2 - by0, 2, 3, dk(col, 0.6));
      for (let yy = 0; yy < T.h; yy++) for (let xx = 0; xx < T.w; xx++) {
        if (!eq(T.p[yy][xx], col)) continue;
        if (!T.get(xx, yy - 1)) T.p[yy][xx] = natal ? WHITE : lite; else if (xx < lx - 1 && (xx + yy) % 2 === 0) T.p[yy][xx] = lite;
      }
      L.paste(T, bx0, by0);
    }
  });
}
function elCabana(L, lights, c) {
  const { w, hz, s, th } = c, natal = th.name === 'natal';
  const cx = R(w * 0.3), bw = R(22 * s), bh = R(12 * s), base = hz + R(3 * s), q = Math.floor(bw / 4), hb = Math.floor(bw / 2);
  const wall = hx('8a5a30'), dark = hx('5a3a20'), roof = natal ? WHITE : hx('3a2a30');
  L.rect(cx - hb, base - bh, bw, bh, wall);
  for (let yy = base - bh + 2; yy < base; yy += 3) L.rect(cx - hb, yy, bw, 1, dark);
  const rh = R(bw * 0.45);
  L.rect(cx + q, base - bh - rh, 3, rh - 1, hx('7a3a30'));
  for (let i = 0; i < rh + 2; i++) L.rect(cx - i - 1, base - bh - rh + i, 2 * i + 3, 1, i < rh ? roof : dk(roof, 0.8));
  for (let k = 0; k < 3; k++) L.ell(cx + q + 1 + k * 2, base - bh - rh - 3 - k * 4, 1.5 + k * 0.6, 1.5 + k * 0.6, hx('b8b8c8'));
  const wx = cx - q - 2, wy = base - bh + 3, ws = Math.max(3, R(4 * s));
  for (let dy = 0; dy < ws; dy++) for (let dx = 0; dx < ws; dx++) lights.push([wx + dx, wy + dy, dx === Math.floor(ws / 2) || dy === Math.floor(ws / 2) ? dark : th.gold]);
  const dw = Math.max(3, R(4 * s)), dh = Math.max(4, R(7 * s));
  L.rect(cx + 2, base - dh, dw, dh, dark); lights.push([cx + 2 + dw - 1, base - Math.floor(dh / 2), th.gold]);
  const cyc = [hx('e8303a'), hx('ffd23c'), hx('3c8cff'), hx('3cc850')];
  for (let i = 0; i < rh + 1; i += 2) { lights.push([cx - i - 1, base - bh - rh + i + 1, cyc[(i / 2) % 4]]); lights.push([cx + i + 1, base - bh - rh + i + 1, cyc[(i / 2 + 2) % 4]]); }
}
function elMansao(L, lights, c) {
  const { w, hz, s, sc, seed } = c, cx = R(w * 0.62), bw = R(46 * s), bh = R(20 * s), base = hz + 1, hb = Math.floor(bw / 2);
  L.rect(cx - hb, base - bh, bw, bh, sc);
  for (const [gx, gw] of [[cx - hb + R(4 * s), R(14 * s)], [cx + R(4 * s), R(16 * s)]]) L.tri(gx + gw / 2, base - bh - R(gw * 0.6), R(gw * 0.6), sc, 0.85);
  const tw = R(9 * s), tx = cx - hb - R(4 * s), tH = R(bh * 1.9);
  L.rect(tx, base - tH, tw, tH, sc); L.tri(tx + (tw - 1) / 2, base - tH - tw * 2, tw * 2, sc, 0.25);
  const st = Math.max(4, R(6 * s));
  for (let wy = base - bh + R(4 * s); wy < base - R(4 * s); wy += st) for (let wx = cx - hb + R(4 * s); wx < cx + hb - R(3 * s); wx += st) {
    const v = rnd(seed, wx + wy * 3), col = v > 0.55 ? c.th.gold : v > 0.45 ? hx('e8303a') : null;
    if (col) for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) lights.push([wx + dx, wy + dy, col]);
  }
  lights.push([tx + Math.floor(tw / 2), base - tH + R(5 * s), c.th.gold], [tx + Math.floor(tw / 2), base - tH + R(5 * s) + 1, c.th.gold]);
  const fy = base + R(3 * s);
  for (let f = 0; f < w; f += 3) { L.rect(f, fy, 1, R(4 * s) + 1, sc); L.set(f, fy - 1, sc); }
  L.rect(0, fy + R(2 * s), w, 1, sc);
}
function elPortal(L, lights, c) {
  const { w, hz, s, seed } = c, cx = R(w * 0.5), ry = Math.max(6, R(15 * s)), rx = Math.max(4, R(10 * s)), cy = hz - ry - 1, stone = hx('6a6a7a');
  L.ell(cx + 0.5, cy + 0.5, rx + 3, ry + 3, stone); L.rect(cx - rx - 5, hz - 1, 2 * rx + 11, 3, stone);
  for (let y = cy - ry - 3; y < cy + ry + 4; y++) for (let x = cx - rx - 3; x < cx + rx + 4; x++) if (eq(L.get(x, y), stone) && hh(x, y, 5) % 5 === 0) L.set(x, y, dk(stone, 0.75));
  for (let y = cy - ry; y <= cy + ry; y++) for (let x = cx - rx; x <= cx + rx; x++) {
    const d = ((x + 0.5 - cx - 0.5) / rx) ** 2 + ((y + 0.5 - cy - 0.5) / ry) ** 2;
    if (d <= 1) {
      const k = Math.trunc(Math.sqrt(d) * 6 + (Math.atan2(y - cy, x - cx) / Math.PI) * 1.5 + 10) % 3;
      lights.push([x, y, d < 0.1 ? WHITE : [hx('a050e0'), hx('7ae8ff'), hx('ff8cc8')][k]]);
    }
  }
  for (let x = cx - rx * 2; x < cx + rx * 2; x++) for (let y = hz + 2; y < hz + 5; y++) if ((x + y) % 2 === 0) lights.push([x, y, hx('5a2a8a')]);
  for (let k = 0; k < 8; k++) lights.push([R(cx + (rnd(seed, k + 600) - 0.5) * rx * 5), R(cy + (rnd(seed, k + 610) - 0.5) * ry * 2.4), k % 2 ? hx('7ae8ff') : WHITE]);
}
function elTorii(L, lights, c) {
  const { w, hz, s } = c, red = hx('e8303a'), blk = hx('2a1a20');
  const cx = R(w * 0.3), tw = R(30 * s), tH = R(26 * s), base = hz + R(2 * s), pw = Math.max(2, R(2.5 * s)), hw = Math.floor(tw / 2);
  L.rect(cx - hw + R(4 * s), base - tH, pw, tH, red); L.rect(cx + hw - R(4 * s) - pw, base - tH, pw, tH, red);
  L.rect(cx - hw + R(2 * s), base - tH + R(6 * s), tw - R(4 * s), Math.max(1, R(2 * s)), red);
  L.rect(cx - hw, base - tH, tw, Math.max(2, R(3 * s)), red);
  const kb = Math.max(1, R(1.5 * s));
  L.rect(cx - hw - 1, base - tH - kb, tw + 2, kb, blk);
  L.set(cx - hw - 2, base - tH - kb - 1, blk); L.set(cx + hw + 1, base - tH - kb - 1, blk);
  L.rect(cx - 1, base - tH + R(3 * s), 3, Math.max(2, R(3 * s)), blk);
}
function elTemplo(L, lights, c) {
  const { w, hz, s } = c, wall = hx('a02028'), roof = hx('2a2a3a'), gold = c.th.gold, cx = R(w * 0.7), base = hz + 1;
  for (let i = 0; i < 3; i++) {
    const tw = R((22 - 6 * i) * s), th_ = R(6 * s), y0 = base - R(i * 9 * s) - th_, hw = Math.floor(tw / 2);
    L.rect(cx - hw + 2, y0, tw - 4, th_, wall);
    for (let wx = cx - hw + 4; wx < cx + hw - 4; wx += 3) lights.push([wx, y0 + Math.floor(th_ / 2), gold]);
    const rw = tw + R(6 * s), ry_ = y0 - R(2 * s), hr = Math.floor(rw / 2);
    L.rect(cx - hr, ry_, rw, Math.max(2, R(2 * s)), roof);
    L.set(cx - hr - 1, ry_ - 1, roof); L.set(cx + hr, ry_ - 1, roof);
    L.rect(cx - hr + 2, ry_ - 1, rw - 4, 1, mix(roof, WHITE, 0.25));
  }
  const top = base - R(27 * s) - R(6 * s);
  L.rect(cx, top - R(6 * s), 1, R(6 * s), roof); lights.push([cx, top - R(6 * s) - 1, gold]);
}
function elCerejeiras(L, lights, c) {
  const { w, hz, s } = c, pinks = [hx('ffb0d0'), hx('ff8cc8'), hx('e070a0'), hx('ffe0ee')], trunk = hx('4a2a30');
  [0.08, 0.92, 0.5].forEach((fx_, k) => {
    const x0 = R(w * fx_), base = hz + R(4 * s) + k, t = (1 - k * 0.2) * s;
    L.line(x0, base, x0 + R(2 * t), base - R(16 * t), trunk, Math.max(1, R(2 * t)));
    L.line(x0 + R(2 * t), base - R(12 * t), x0 - R(6 * t), base - R(18 * t), trunk);
    L.line(x0 + R(2 * t), base - R(14 * t), x0 + R(8 * t), base - R(20 * t), trunk);
    for (const [bx, by, rx, ry] of [[-6, -20, 7, 5], [4, -24, 8, 6], [9, -18, 6, 4.5], [-1, -16, 6, 4], [-9, -15, 5, 3.5]]) {
      const bcx = x0 + bx * t, bcy = base + by * t, rxx = rx * t, ryy = ry * t;
      for (let yy = Math.floor(bcy - ryy) - 1; yy < Math.floor(bcy + ryy) + 2; yy++) for (let xx = Math.floor(bcx - rxx) - 1; xx < Math.floor(bcx + rxx) + 2; xx++) {
        const dx = (xx + 0.5 - bcx) / rxx, dy = (yy + 0.5 - bcy) / ryy;
        if (dx * dx + dy * dy <= 1) L.set(xx, yy, dy < -0.55 && dx < 0.2 ? pinks[3] : dy < 0 ? pinks[0] : dy < 0.5 || (xx + yy) % 2 ? pinks[1] : pinks[2]);
      }
    }
  });
}
function elCemiterio(L, lights, c) {
  const { w, hz, s, seed, sc } = c, stone = hx('8a8aa0'), sd = hx('5a5a70'), fh = Math.max(4, R(6 * s));
  for (let f = 0; f < w; f += 4) { L.rect(f, hz - fh, 1, fh + 1, sc); L.set(f, hz - fh - 1, sc); }
  L.rect(0, hz - fh + 2, w, 1, sc);
  for (let k = 0; k < 5; k++) {
    const x = R(w * (0.06 + 0.19 * k + 0.05 * rnd(seed, k + 80))), base = hz + R((4 + 6 * rnd(seed, k + 90)) * s) + R((k % 2) * 3 * s);
    const kind = k % 3, tw = Math.max(4, R(7 * s)), tH = Math.max(6, R((9 + 4 * rnd(seed, k + 70)) * s)), a3 = R(3 * s);
    L.ell(x + tw / 2, base, tw * 0.8, Math.max(1.5, 2 * s), dk(c.ground, 0.7));
    if (kind === 0) { L.rect(x, base - tH + a3, tw, tH - a3, stone); L.ell(x + tw / 2, base - tH + a3 + 0.5, tw / 2, a3 + 0.5, stone); }
    else if (kind === 1) { L.rect(x + Math.floor(tw / 2) - 1, base - tH, 3, tH, stone); L.rect(x, base - tH + a3, tw, 3, stone); }
    else { L.rect(x + 1, base - tH, tw - 2, tH, stone); L.tri(x + (tw - 1) / 2, base - tH - R(4 * s), R(4 * s), stone, 0.6); }
    L.rect(x + tw - 1, base - tH + R(4 * s), 1, Math.max(1, tH - R(4 * s)), sd);
    if (kind !== 1) for (let gy = base - tH + R(5 * s); gy < base - 2; gy += 2) L.rect(x + 2, gy, Math.max(1, tw - 4), 1, sd);
  }
}
function elEspantalho(L, lights, c) {
  const { w, h, hz, s, th } = c, x0 = R(w * 0.74), base = hz + R((h - hz) * 0.35), ph = R(40 * s);
  const wood = hx('5a3a20'), burlap = hx('c8a060'), sh1 = hx('8a2a2a'), sh2 = hx('5a1a1a'), straw = hx('e8c050'), hat = hx('3a2a20');
  L.rect(x0, base - ph, 2, ph, wood); L.rect(x0 - R(10 * s), base - ph + R(10 * s), R(22 * s), 2, wood);
  const sx0 = x0 - R(5 * s), sy0 = base - ph + R(8 * s), sw = R(12 * s), shh = R(12 * s);
  for (let yy = sy0; yy < sy0 + shh; yy++) for (let xx = sx0; xx < sx0 + sw; xx++) L.set(xx, yy, (Math.floor(xx / 2) + Math.floor(yy / 2)) % 2 ? sh1 : sh2);
  for (let xx = x0 - R(10 * s); xx < x0 + R(12 * s); xx++) if (xx < sx0 || xx >= sx0 + sw) { L.set(xx, base - ph + R(10 * s), sh1); L.set(xx, base - ph + R(11 * s), sh2); }
  for (let k = 0; k < 3; k++) { L.set(x0 - R(10 * s) - 1, base - ph + R(10 * s) + k - 1, straw); L.set(x0 + R(12 * s), base - ph + R(10 * s) + k - 1, straw); }
  for (let xx = sx0; xx < sx0 + sw; xx += 2) L.set(xx, sy0 + shh, straw);
  const hy = base - ph + R(4 * s);
  L.ell(x0 + 1, hy, Math.max(2.5, 4.5 * s), Math.max(2.5, 4.5 * s), burlap);
  for (let xx = x0 - R(2 * s); xx < x0 + R(3 * s) + 1; xx++) { lights.push([xx, hy + R(2.5 * s), K]); if (xx % 2 === 0) lights.push([xx, hy + R(2.5 * s) - 1, K]); }
  const ec = th.name === 'terror' ? hx('e8303a') : th.gold;
  lights.push([x0 - R(1.5 * s), hy - 1, ec], [x0 + R(2 * s) + 1, hy - 1, ec]);
  L.rect(x0 - R(6 * s), base - ph - 1, R(14 * s), 2, hat); L.rect(x0 - R(3 * s), base - ph - R(5 * s), R(8 * s), R(4 * s), hat);
  L.set(x0, base - ph - R(3 * s), hx('7a5a30'));
}
function elMilharal(L, lights, c) {
  const { w, h, hz, seed, s, th } = c, corn = mix(c.sc, hx('4a5a18'), 0.55), cornL = mix(corn, hx('c8c050'), 0.3), tassel = mix(th.gold, corn, 0.3);
  for (const [base, f] of [[R(hz + (h - hz) * 0.2), 0.5], [R(hz + (h - hz) * 0.55), 0.75], [h - 1, 1.0]]) {
    const step = f > 0.6 ? 3 : 2;
    for (let x = base % 2; x < w; x += step) {
      const ht = R((7 + Math.floor(rnd(seed, x + base) * 8)) * f * Math.max(0.8, s));
      L.rect(x, base - ht, 1, ht + 1, corn);
      for (let ly = base - ht + 3; ly < base; ly += 4) { const sd = (x + ly) % 2 ? -1 : 1; L.set(x + sd, ly, cornL); L.set(x + sd * 2, ly + 1, corn); }
      lights.push([x, base - ht - 1, tassel]);
    }
  }
}
function elOlhos(L, lights, c) {
  const { w, h, hz, seed, th } = c;
  for (let k = 0; k < 3; k++) {
    const x = R(w * (0.15 + 0.7 * rnd(seed, k + 40))), y = R(hz - 2 + (h - hz) * 0.6 * rnd(seed, k + 50)), col = k % 2 === 0 ? hx('e8303a') : th.gold;
    for (let gx = x - 1; gx < x + 4; gx++) for (let gy = y - 1; gy < y + 2; gy++) if ((gx + gy) % 2 === 0) lights.push([gx, gy, dk(col, 0.4)]);
    lights.push([x, y, col], [x + 2, y, col]);
  }
}
function elArvore(L, lights, c) {
  const { h, hz, w, sc } = c, x0 = R(w * 0.14), base = hz + 3, t = Math.min(h, w * 0.7);
  L.line(x0, base, x0, base - t * 0.35, sc, 2);
  L.line(x0, base - t * 0.22, x0 - 8, base - t * 0.32, sc); L.line(x0 + 1, base - t * 0.27, x0 + 9, base - t * 0.38, sc);
  L.line(x0, base - t * 0.33, x0 - 5, base - t * 0.42, sc); L.line(x0 + 5, base - t * 0.33, x0 + 7, base - t * 0.43, sc);
}
function elPassaros(L, lights, c) {
  const { w, h, seed, sc, cel } = c, bx = (cel.x != null ? +cel.x : 0.5) * w, by = (cel.y != null ? +cel.y : 0.25) * h;
  for (let k = 0; k < 6; k++) {
    const x = R(bx + (rnd(seed, k + 60) - 0.5) * w * 0.4), y = R(by + (rnd(seed, k + 70) - 0.5) * h * 0.3);
    for (const [dx, dy] of [[-2, -1], [-1, 0], [0, 0], [1, 0], [2, -1]]) L.set(x + dx, y + dy, sc);
  }
}
function elMorcegos(L, lights, c) {
  const { w, hz, seed, sc } = c;
  for (let k = 0; k < 7; k++) {
    const x = R(w * (0.1 + 0.8 * rnd(seed, k + 200))), y = R(hz * (0.1 + 0.6 * rnd(seed, k + 210))), z = rnd(seed, k + 220) < 0.6 ? 1 : 2;
    for (const [dx, dy] of [[-3, -1], [-2, 0], [-1, 0], [0, 0], [1, 0], [2, 0], [3, -1], [-2, -1], [2, -1], [0, 1]]) L.rect(x + dx * z, y + dy * z, z, z, sc);
  }
}
function elDragao(L, lights, c) {
  const { w, s } = c, sc = mix(hx('7a1a2a'), c.low, 0.15), cx = R(w * 0.3), cy = R(c.hz * (c.h > w ? .62 : .3)), k = Math.max(1.1, s * 1.3);
  L.ell(cx, cy, 7 * k, 3 * k, sc);
  L.line(cx + R(5 * k), cy - 1, cx + R(10 * k), cy - R(4 * k), sc, Math.max(1, R(2 * k)));
  L.ell(cx + 12 * k, cy - 4 * k, 3 * k, 2 * k, sc);
  L.set(cx + R(11 * k), cy - R(7 * k), sc); L.set(cx + R(12 * k), cy - R(7 * k) - 1, sc);
  L.line(cx - R(6 * k), cy, cx - R(14 * k), cy + R(3 * k), sc, Math.max(1, R(1.5 * k))); L.line(cx - R(14 * k), cy + R(3 * k), cx - R(18 * k), cy + R(1 * k), sc);
  L.tri(cx - R(18 * k), cy - R(1 * k), R(3 * k), sc, 0.8);
  L.poly([[cx - 2 * k, cy - 1], [cx - 9 * k, cy - 12 * k], [cx - 4 * k, cy - 9 * k], [cx + 1 * k, cy - 13 * k], [cx + 3 * k, cy - 8 * k], [cx + 4 * k, cy - 1]], sc);
  L.rect(cx - R(3 * k), cy + R(2 * k), 1, R(2 * k) + 1, sc); L.rect(cx + R(3 * k), cy + R(2 * k), 1, R(2 * k) + 1, sc);
  lights.push([cx + R(13 * k), cy - R(4.5 * k), hx('ffd23c')]);
  const mx = cx + R(15 * k), my = cy - R(4 * k);
  for (let i = 1; i < R(9 * k); i++) for (let j = -Math.floor(i / 3); j <= Math.floor(i / 3); j++)
    if ((i + j) % 2 === 0 || i < 3) lights.push([mx + i, my + j, i < 3 ? hx('fff080') : i < 6 ? hx('ff8c2a') : hx('e8303a')]);
}
const EL_FAR = { montanhas: (L, l, c) => elMontanhas(L, l, c, false), montanhas_nevadas: (L, l, c) => elMontanhas(L, l, c, true), skyline: elSkyline, cidade_cyber: elCyber, castelo_gotico: elCastelo, templo_japones: elTemplo };
const EL_MID = { floresta_pinheiros: elFloresta, cabana_luzes: elCabana, mansao_assombrada: elMansao, portal_magico: elPortal, torii: elTorii, cerejeiras: elCerejeiras, cemiterio: elCemiterio, espantalho: elEspantalho, arvore_morta: elArvore };
const EL_FRONT = { milharal: elMilharal, olhos: elOlhos };
const EL_FLY = { passaros: elPassaros, morcegos: elMorcegos, dragao: elDragao };
function grEstrada(r, c) {
  const { w, h, hz, s, th, ground } = c, road = th.name === 'terror' ? hx('3a3038') : mix(ground, hx('5a5a6a'), 0.6);
  for (let y = hz; y < h; y++) {
    const t = (y - hz) / Math.max(1, h - hz), half = 1 + t * w * 0.32;
    r.rect(R(w / 2 - half), y, R(2 * half), 1, road);
    r.set(R(w / 2 - half), y, mix(road, WHITE, 0.3)); r.set(R(w / 2 + half) - 1, y, mix(road, WHITE, 0.3));
    const seg = Math.max(1, Math.floor(2 + t * 5));
    if (Math.floor((y - hz) / seg) % 2 === 0) r.rect(R(w / 2 - t * 1.5), y, Math.max(1, R(t * 3)), 1, mix(th.gold, road, 0.3));
  }
  const cy = hz + Math.max(2, R((h - hz) * 0.12)), cx = R(w / 2) - 3;
  for (let y = cy + 1; y < h; y++) {
    const t2 = (y - cy) / Math.max(1, h - cy), half = 1 + t2 * w * 0.16;
    for (let x = R(w / 2 - half); x < R(w / 2 + half); x++) { const b = r.get(x, y); if (b && (x + y) % 2 === 0) r.set(x, y, mix(b, hx('fff0a0'), 0.25 * (1 - t2) + 0.08)); }
  }
  r.rect(cx, cy - 2, 6, 2, hx('140a10')); r.rect(cx + 1, cy - 3, 4, 1, hx('140a10'));
  r.set(cx, cy - 1, hx('fff8c0')); r.set(cx + 5, cy - 1, hx('fff8c0'));
  for (let k = 0; k < 4; k++) {
    const t = (k + 1) / 5, y = hz + R(t * t * (h - hz)), x = R(w / 2 - (1 + t * t * w * 0.32) - 3 - t * 6), hp = R((4 + t * 18) * s);
    r.rect(x, y - hp, t > 0.5 ? 2 : 1, hp, th.silhouette); r.rect(x - R(t * 3), y - hp, 1 + R(t * 6), 1, th.silhouette);
  }
}
function grOceano(r, c) {
  const { w, h, hz, seed, sky, cel } = c, water = mix(sky[sky.length - 1], hx('1e3a80'), 0.55);
  r.grad([mix(water, WHITE, 0.15), water, dk(water, 0.55)], hz, h);
  r.rect(0, hz, w, 1, mix(sky[sky.length - 1], WHITE, 0.35));
  for (let y = hz + 1; y < h; y++) {
    const t = (y - hz) / Math.max(1, h - hz);
    for (let x = 0; x < w; x++) if (rnd(seed, x * 31 + y * 17) > 0.93 - t * 0.05) r.rect(x, y, 1 + R(t * 4), 1, mix(r.get(x, y) || water, WHITE, 0.25));
  }
  let mc = { lua: 'fff0b0', lua_cheia: 'fff0b0', lua_crescente: 'fff0b0', lua_sangue: 'e8303a', sol: 'ffd23c', sol_poente: 'ffb060' }[cel.type || 'nenhum'];
  if (mc) {
    mc = hx(mc); const cx = R((cel.x != null ? +cel.x : 0.75) * w);
    for (let y = hz + 1; y < h; y++) {
      const t = (y - hz) / Math.max(1, h - hz);
      if ((y + seed) % 2 === 0 || t < 0.2) { const hw = R(1 + t * 5 * rnd(seed, y + 400) + 1); r.rect(cx - hw, y, 2 * hw, 1, mix(mc, water, 0.25 + t * 0.4)); }
    }
  }
}
function scMasmorra(r, c) {
  const { w, h, hz, seed, s } = c, wall = hx('3a3040'), mort = hx('1a1420'), fl = hx('2a2028');
  r.rect(0, 0, w, h, wall);
  const bh = Math.max(4, R(5 * s)), bw = bh * 2;
  for (let row = 0; row < Math.floor(hz / bh) + 1; row++) {
    const y = row * bh, off = (row % 2) * Math.floor(bw / 2);
    r.rect(0, y, w, 1, mort);
    for (let x = -off; x < w; x += bw) {
      r.rect(x, y, 1, bh, mort);
      const v = rnd(seed, (x + off + 50) * 3 + row * 7);
      if (v > 0.6) r.rect(x + 1, y + 1, bw - 1, bh - 1, mix(wall, WHITE, 0.07)); else if (v < 0.25) r.rect(x + 1, y + 1, bw - 1, bh - 1, dk(wall, 0.85));
      r.rect(x + 1, y + 1, bw - 1, 1, mix(wall, WHITE, 0.15));
    }
  }
  r.grad([fl, dk(fl, 0.6)], hz, h);
  for (let y = hz; y < h; y += 4) r.rect(0, y, w, 1, mort);
  for (let k = -6; k < 7; k++) r.line(w / 2 + k * 3, hz, w / 2 + k * w * 0.25, h, mort);
  const ax = R(w / 2), ar = Math.max(5, R(9 * s));
  r.ell(ax + 0.5, hz - ar * 2 + 0.5, ar + 2, ar + 2, hx('5a5060')); r.rect(ax - ar - 1, hz - ar * 2, 2 * ar + 3, ar * 2, hx('5a5060'));
  r.ell(ax + 0.5, hz - ar * 2 + 0.5, ar, ar, hx('0a060c')); r.rect(ax - ar + 1, hz - ar * 2, 2 * ar - 1, ar * 2, hx('0a060c'));
  for (const [tx, ty] of [[R(w * 0.2), R(hz * 0.5)], [R(w * 0.8), R(hz * 0.5)]]) {
    const gr = 16 * s;
    for (let y = R(ty - gr); y < R(ty + gr); y++) for (let x = R(tx - gr); x < R(tx + gr); x++) {
      const d = dist(x, y, tx, ty);
      if (d < gr && (x + y) % 2 === 0 && r.get(x, y)) r.set(x, y, mix(r.get(x, y), hx('ff8c2a'), 0.35 * (1 - d / gr)));
    }
    r.rect(tx - 1, ty, 3, 2, hx('6a6a7a')); r.rect(tx, ty - R(4 * s), 1, R(4 * s), hx('6e4020'));
    const fy = ty - R(4 * s);
    for (const [dx, dy, col] of [[0, -1, 'ff8c2a'], [-1, -1, 'e8303a'], [1, -1, 'e8303a'], [0, -2, 'ffd23c'], [-1, -2, 'ff8c2a'], [1, -2, 'ff8c2a'], [0, -3, 'fff080'], [0, -4, 'ffd23c']]) r.set(tx + dx, fy + dy, hx(col));
  }
}
function scCinemaRoom(r, c) {
  const { w, h, s } = c;
  r.grad([hx('0e0814'), hx('1a0e20'), hx('120a18')], 0, h);
  const sx0 = R(w * 0.12), sx1 = R(w * 0.88), sy0 = R(h * 0.08), sy1 = R(h * 0.5), gl = 18 * s;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = Math.max(sx0 - x, 0, x - sx1), dy = Math.max(sy0 - y, 0, y - sy1), d = Math.sqrt(dx * dx + dy * dy);
    if (d > 0 && d < gl && (x + y) % 2 === 0) r.set(x, y, mix(r.get(x, y), hx('7ab0ff'), 0.28 * (1 - d / gl)));
  }
  r.grad([hx('f0f8ff'), hx('a8d0ff'), hx('7a90e0')], sy0, sy1, sx0, sx1);
  r.frame(sx0 - 1, sy0 - 1, sx1 - sx0 + 2, sy1 - sy0 + 2, K);
  const cw = Math.max(2, R(4 * s));
  for (const side of [sx0 - cw - 1, sx1 + 1]) for (let x = side; x < side + cw; x++) r.rect(x, sy0 - 3, 1, sy1 - sy0 + 6, x % 2 ? hx('a01828') : hx('6a0a18'));
  const sw = Math.max(6, R(9 * s)), sh = Math.max(4, R(6 * s));
  for (const row of [2, 1, 0]) {
    const y = h - 2 - row * R(8 * s), base = mix(hx('a01828'), K, row * 0.22);
    for (let x = -row * 3; x < w; x += sw + 1) { r.rect(x, y - sh, sw, sh + 2, base); r.rect(x, y - sh, sw, 1, mix(base, WHITE, 0.3)); r.rect(x + sw - 1, y - sh, 1, sh + 2, dk(base, 0.6)); }
    if (row === 1) for (const hp of [R(w / 2) - sw, R(w / 2) + 2]) r.ell(hp + sw / 2, y - sh - 2.5 * s, 3 * s, 3.5 * s, K);
  }
}
function particles(r, weather, c, inten) {
  const { w, h, hz, seed, sky } = c;
  if (weather === 'neve') {
    for (let k = 0; k < R(((w * h) / 60) * inten); k++) { const x = (k * 37 + seed * 11) % w, y = (k * 53 + seed * 7) % h; r.set(x, y, WHITE); if (k % 5 === 0) for (const [dx, dy] of N4) r.set(x + dx, y + dy, hx('c8f0ff')); }
  } else if (weather === 'chuva') {
    const rc = mix(sky[sky.length - 1], hx('c8c8ff'), 0.6);
    for (let k = 0; k < R(((w * h) / 90) * inten); k++) { const x = (k * 37 + seed * 11) % w, y = (k * 53 + seed * 7) % h; for (let i = 0; i < 3; i++) r.set(x - i, y + i * 2, rc); }
  } else if (weather === 'cinzas') {
    for (let k = 0; k < R(((w * h) / 120) * inten) + 4; k++) { const x = (k * 37 + seed * 11) % w, y = (k * 53 + seed * 7) % h; r.set(x, y, k % 3 === 0 ? hx('ff8c2a') : hx('6a5a6a')); }
  } else if (weather === 'vaga_lumes') {
    for (let k = 0; k < R(((w * h) / 400) * inten) + 3; k++) {
      const x = (k * 37 + seed * 11) % w, y = hz - 6 + ((k * 53 + seed * 7) % Math.max(1, h - hz + 4));
      for (const [dx, dy] of N4) { const b = r.get(x + dx, y + dy); if (b) r.set(x + dx, y + dy, mix(b, hx('c8ff60'), 0.4)); }
      r.set(x, y, hx('e8ff90'));
    }
  } else if (weather === 'petalas') {
    for (let k = 0; k < R(((w * h) / 110) * inten) + 3; k++) {
      const x = (k * 37 + seed * 11) % w, y = (k * 53 + seed * 7) % h, col = k % 3 ? hx('ffb0d0') : hx('ff8cc8');
      r.set(x, y, col); r.set(x + 1, y + (k % 2), k % 4 === 0 ? hx('e070a0') : col);
    }
  } else if (weather === 'neon_rain') {
    const cols = [hx('ff3ad0'), hx('3ae8ff'), hx('7a6aff')];
    for (let k = 0; k < R(((w * h) / 150) * inten); k++) {
      const x = (k * 37 + seed * 11) % w, y = (k * 53 + seed * 7) % h, col = cols[k % 3];
      for (let i = 0; i < 4; i++) { const b = r.get(x, y + i); if (b) r.set(x, y + i, mix(b, col, 0.85 - i * 0.2)); }
    }
  } else if (weather === 'neblina') {
    const fog = hx('c8c0d8'), top = Math.max(0, hz - R(h * 0.12));
    for (let y = top; y < h; y++) {
      const t = (y - top) / Math.max(1, h - top), band = 0.26 * (1 - Math.abs(t - 0.35) * 1.2);
      if (band <= 0) continue;
      for (let x = 0; x < w; x++) { const wisp = 0.5 + 0.5 * Math.sin(x / 7 + y * 0.9 + seed); if (rnd(seed, x * 7 + y * 131) < band * (0.6 + 0.6 * wisp)) r.set(x, y, mix(r.get(x, y), fog, 0.35)); }
    }
  }
}
// Último plano, com elementos grandes nas bordas para enquadrar o centro da obra.
function foreground(r, sils, th, shift) {
  const forest = sils.includes('floresta_pinheiros') || sils.includes('cabana_luzes');
  const town = sils.includes('skyline') || sils.includes('cidade_cyber');
  const spooky = sils.includes('mansao_assombrada') || sils.includes('cemiterio') || sils.includes('milharal');
  if ((!forest && !town && !spooky) || r.w < 80 || r.h < 45) return;
  const dark = mix(K, th.dark, .6), rim = mix(SHADE, th.accent2, .33);
  const lamp = spooky ? hx('fb564c') : town ? hx('7ae8ff') : th.gold;
  for (const side of [1, -1]) {
    const X = i => (side > 0 ? 0 : r.w - 1) + side * i + shift;
    const base = r.h - 1, h = Math.min(55, R(r.h * (side > 0 ? .53 : .4)));
    if (forest) {
      for (let k = 0; k < 4; k++) {
        const len = R((k + 2) * h / 10), top = base - h + R(k * h / 6);
        for (let y = 0; y <= len; y++) {
          const w = R(y * .65);
          r.line(X(-8), top + y, X(w), top + y, dark);
          r.set(X(w), top + y, rim);
          if (y % 4 === 0) r.rect(X(w), top + y, 2, 1, mix(th.ground, SUN, .3));
          if (y % 7 === 4) r.set(X(w - 2), top + y + 1, lamp);
        }
      }
    } else {
      const cy = base - h;
      r.line(X(-10), base - 8, X(27), base - 8, dark, 2);
      r.line(X(-10), base - 9, X(26), base - 9, rim);
      for (let x = -6; x < 27; x += 5) r.rect(X(x), base - 7, 2, 8, dark);
      const cx = X(9);
      r.rect(cx - 1, cy + 4, 3, h, dark);
      r.rect(cx - 1, cy + 4, 1, h, rim);
      for (let y = -10; y <= 10; y++) for (let x = -10; x <= 10; x++) {
        const d = x*x + y*y, c = r.get(cx + x, cy + y);
        if (c && d < 100) r.set(cx + x, cy + y, mix(c, lamp, (100 - d) / 330));
      }
      r.rect(cx - 3, cy - 3, 7, 9, dark);
      r.tri(cx, cy - 7, 5, dark, 1);
      r.set(cx, cy - 8, th.gold);
      r.rect(cx - 2, cy - 3, 5, 7, lamp);
      r.rect(cx - 1, cy - 2, 3, 4, SUN);
      r.rect(cx, cy - 3, 1, 7, dark);
      r.rect(cx - 4, cy - 4, 9, 1, rim);
    }
  }
}

// Paralaxe sob demanda. Não mantém timers nem lê o vídeo.
export function renderScene(scnIn, w, h, th, parallax = 0) {
  const pan = Number.isFinite(parallax) ? Math.max(-1, Math.min(1, parallax)) : 0;
  const base = DEFAULT_SCENES[th.name] || DEFAULT_SCENES.neutro, scn = { ...base };
  for (const [k, v] of Object.entries(scnIn || {})) if (v != null && v !== '' && !(Array.isArray(v) && !v.length)) scn[k] = v;
  const seed = parseInt(scn.seed || 7, 10) || 7;
  const sils = [];
  for (let s_ of scn.silhouettes || []) { s_ = ALIAS_SIL[s_] || s_; if (!sils.includes(s_)) sils.push(s_); }
  let weather = scn.weather || 'nenhum'; if (weather === 'vagalumes') weather = 'vaga_lumes';
  const inten = scn.intensity != null ? parseFloat(scn.intensity) : 0.5;
  const sky = scn.sky && scn.sky.length ? scn.sky.map((c) => hx(c)) : th.sky;
  let hz = R(h * (parseFloat(scn.horizon) || 0.72)); if (sils.includes('espaco')) hz = h;
  const ground = scn.ground ? hx(scn.ground) : th.ground, sc = scn.silhouetteColor ? hx(scn.silhouetteColor) : th.silhouette, cel = scn.celestial || {};
  const s = Math.max(0.7, Math.min(w / 160, h / 90));
  const c = { w, h, hz, seed, th, sky, low: sky[sky.length - 1], ground, cel, s, sc };
  const r = new Raster(w, h), fx = scn.skyFx || [];
  if (sils.includes('masmorra')) scMasmorra(r, c);
  else if (sils.includes('sala_cinema')) scCinemaRoom(r, c);
  else {
    r.grad(sky, 0, hz);
    if (fx.includes('galaxia')) fxGalaxia(r, w, hz, seed);
    if (fx.includes('aurora')) fxAurora(r, w, hz, seed);
    if (weather === 'estrelas' || th.name !== 'terror' || fx.includes('galaxia') || sils.includes('espaco')) {
      const n = R(((w * hz) / 90) * (weather === 'estrelas' ? inten * 2 : 0.6)), cols = [WHITE, th.gold, hx('7ae8ff')];
      for (let k = 0; k < n; k++) {
        const x = (k * 41 + 7 + seed) % w, y = (k * 29 + 3 + seed * 3) % Math.max(1, hz - 2);
        r.set(x, y, cols[k % 3]);
        if (k % 6 === 0) for (const [dx, dy] of N4) r.set(x + dx, y + dy, mix(cols[k % 3], sky[0], 0.5));
      }
    }
    drawCelestial(r, cel, w, h, hz, th, sky);
    if (fx.includes('nuvens')) fxNuvens(r, w, h, hz, seed, s);
    if (hz < h) r.grad([ground, mix(ground, SHADE, .56)], hz, h);
  }
  const plane = (table, order, tone, outl) => {
    let L = new Raster(w, h); const lights = [];
    c.sc = mix(sc, c.low, tone);
    for (const name of order) if (sils.includes(name) && table[name]) table[name](L, lights, c);
    const offset = R(pan * (table === EL_FAR ? 1 : table === EL_MID ? 3 : 5));
    if (outl) L = outline(rim(L, mix(mix(c.sc, c.low, 0.45), SUN, .15)));
    r.paste(L, offset, 0);
    for (const [x, y, col] of lights) for (const [dx, dy] of N4) {
      const a = x + offset + dx, b = y + dy, c = r.get(a, b);
      if (c) r.set(a, b, mix(c, col, .18));
    }
    for (const [x, y, col] of lights) r.set(x + offset, y, col);
  };
  plane(EL_FAR, ORDER_FAR, 0.5, false);
  if (sils.includes('oceano')) grOceano(r, c);
  if (sils.includes('estrada_farois')) grEstrada(r, c);
  plane(EL_MID, ORDER_MID, 0.18, true);
  plane(EL_FRONT, ORDER_FRONT, 0.0, true);
  plane(EL_FLY, ORDER_FLY, 0.0, true);
  if (sils.includes('nave')) {
    const nx = R(w * 0.68), ny = R(h * 0.22);
    for (let y = ny + 3; y < hz + 4; y++) { const half = 2 + (y - ny) * 0.35; for (let x = R(nx - half); x <= R(nx + half); x++) { const b = r.get(x, y); if (b && (x + y) % 2 === 0) r.set(x, y, mix(b, hx('7ae8ff'), 0.35)); } }
    const S = new Raster(w, h); S.ell(nx + 0.5, ny + 1, 10, 3, hx('8a8aa0')); S.ell(nx + 0.5, ny - 1.5, 4.5, 3, hx('7ae8ff'));
    r.paste(outline(bevel(S)));
    r.set(nx - 6, ny + 1, th.gold); r.set(nx, ny + 2, hx('e8303a')); r.set(nx + 6, ny + 1, hx('3cc850'));
  }
  foreground(r, sils, th, R(pan * 7));
  particles(r, weather, c, inten);
  return r;
}

// ------------------------------------------------------------ molduras, ícones e legibilidade
const FRAME_PAL = {
  cinema_classico: { paper: 'fff4dc', band: 'e8303a', ink: '3a1a30', gold: 'ffd23c', accent2: '3c8cff', text: 'ffffff' },
  natal_ouro: { paper: 'fff4dc', band: 'c81e2a', ink: '7a1020', gold: 'ffd23c', accent2: '1e7a34', text: 'ffffff' },
  terror_gotico: { paper: '1e0c12', band: '8a1020', ink: 'e8dcc0', gold: 'c8a060', accent2: '5a2890', text: 'e8dcc0' },
  cyber_neon: { paper: '0e0a1e', band: 'ff3ad0', ink: '3ae8ff', gold: 'ffe84a', accent2: '3ae8ff', text: 'ffffff' },
  anime_pop: { paper: 'fff0f8', band: 'ff5aa8', ink: '5a2c6a', gold: 'ffd23c', accent2: '7ad8ff', text: 'ffffff' },
  rpg_pergaminho: { paper: 'e8d4a8', band: '6e4020', ink: '4a2810', gold: 'ffd23c', accent2: '3a6a3a', text: 'fff4dc' },
};
const DRAPE = { cinema_classico: 'a01828', natal_ouro: 'b01828', terror_gotico: '5a0a14', cyber_neon: '4a1a8a', anime_pop: 'ff6aa8', rpg_pergaminho: '2a6a3a' };
function frameStyle(rec) { if (FRAME_STYLES.includes(rec.frameStyle)) return rec.frameStyle; return { natal: 'natal_ouro', terror: 'terror_gotico' }[rec.theme] || 'cinema_classico'; }
function theme2(rec, style) {
  const name = THEMES[rec.theme] ? rec.theme : 'neutro', t = { ...THEMES[name], ...FRAME_PAL[style] };
  for (const [k, v] of Object.entries(rec.colors || {})) if (v && k in t) t[k] = v;
  const out = { name };
  for (const [k, v] of Object.entries(t)) out[k] = k === 'sky' ? v.map((c) => hx(c)) : hx(v);
  return out;
}
function textBox(r, x, y, w, h, col, t = 0.55) {
  for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) {
    const ey = yy === y || yy === y + h - 1, ex = xx === x || xx === x + w - 1;
    if (ey && ex) continue;
    const c = r.get(xx, yy); if (c) r.set(xx, yy, mix(c, col, ey || ex ? t * 0.6 : t));
  }
}
function icon(r, name, x, y, main, th) {
  const cm = { o: K, a: main, w: WHITE, r: th.band, y: th.gold };
  AV.icons[name].forEach((row, j) => [...row].forEach((ch, i) => { if (ch !== '.') r.set(x + i, y + j, cm[ch]); }));
}
const decoMap = (th) => ({ band: th.band, gold: th.gold });
const CORNER_PAT = { natal_ouro: 'holly', terror_gotico: 'gotico', cyber_neon: 'neon', anime_pop: 'sparkle', rpg_pergaminho: 'rpg', cinema_classico: 'estrela' };
function styleCorners(r, x, y, w, h, style, th) {
  const p = CORNER_PAT[style], rows = AV.decos[p].rows, pw = rows[0].length, ph = rows.length, cm = decoMap(th);
  drawPat(r, p, x - 2, y - 2, cm); drawPat(r, p, x + w - pw + 2, y - 2, cm, true);
  drawPat(r, p, x - 2, y + h - ph + 2, cm, false, true); drawPat(r, p, x + w - pw + 2, y + h - ph + 2, cm, true, true);
}
function styleArtFx(a, style, th) {
  const w = a.w, h = a.h;
  if (style === 'natal_ouro') { for (let x = 0; x < w; x++) { const b = R(1.5 + 1.5 * Math.sin(x / 2.5)); for (let y = 0; y < b; y++) a.set(x, y, WHITE); a.set(x, b, hx('c8f0ff')); } }
  else if (style === 'terror_gotico') { for (let x = 3; x < w; x += 9) { const ln = 2 + ((x * 7) % 7); a.rect(x, 0, 1, ln, hx('a01828')); a.set(x, ln, hx('e8303a')); } }
  else if (style === 'cyber_neon') {
    for (let y = 1; y < h; y += 2) for (let x = 0; x < w; x++) { const c = a.p[y][x]; if (c) a.p[y][x] = mix(c, K, 0.14); }
    const cc = hx('3ae8ff');
    for (const [bx, by, sx, sy] of [[2, 2, 1, 1], [w - 3, 2, -1, 1], [2, h - 3, 1, -1], [w - 3, h - 3, -1, -1]]) for (let i = 0; i < 5; i++) { a.set(bx + i * sx, by, cc); a.set(bx, by + i * sy, cc); }
  } else if (style === 'anime_pop') {
    for (let gy = 0; gy < 26; gy += 4) for (let gx = w - 26; gx < w; gx += 4) {
      const k = (gx - (w - 26) + (26 - gy)) / 52;
      if (k > 0.45) { const c = a.get(gx, gy); if (c) { a.set(gx, gy, mix(c, WHITE, 0.5)); if (k > 0.7) { a.set(gx + 1, gy, mix(c, WHITE, 0.5)); a.set(gx, gy + 1, mix(c, WHITE, 0.5)); a.set(gx + 1, gy + 1, mix(c, WHITE, 0.5)); } } }
    }
    for (const [sx, sy] of [[6, h - 8], [w - 10, 10]]) drawPat(a, 'sparkle', sx, sy, decoMap(th));
  } else if (style === 'rpg_pergaminho') {
    const sep = hx('6e4020');
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const d = Math.min(x, y, w - 1 - x, h - 1 - y); if (d < 6 && hh(x, y, 9) % 6 < 6 - d) a.p[y][x] = a.p[y][x] ? mix(a.p[y][x], sep, 0.35) : null; }
  }
}
function stationery(r, th) {
  // Fibras curtas de papel, uma dobra fria e costura a dois fios.
  const dark = mix(th.paper, SHADE, .11), warm = mix(th.paper, SUN, .26);
  for (let y = 0; y < r.h; y++) {
    for (let x = (y * 11 + Math.floor(y / 4)) % 23; x < r.w; x += 23) {
      r.rect(x, y, 2, 1, y % 3 ? dark : warm);
    }
  }
  r.frame(0, 0, r.w, r.h, mix(th.paper, SHADE, .45));
  for (const y of [6, r.h - 7]) for (let x = 8; x < r.w - 9; x += 4) {
    r.rect(x, y, 2, 1, mix(th.band, th.paper, .42));
    r.rect(x, y + 1, 2, 1, warm);
  }
}

function styleMargin(r, W, H, style, th) {
  stationery(r, th);
  const band = th.band, paper = th.paper;
  if (style === 'rpg_pergaminho') for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (hh(Math.floor(x / 2), Math.floor(y / 2), 3) % 100 < 18) r.set(x, y, dk(paper, 0.92));
    const d = Math.min(x, y, W - 1 - x, H - 1 - y); if (d < 4 && hh(x, y, 4) % 100 < (4 - d) * 22) r.set(x, y, dk(paper, 0.7));
  }
  if (style === 'anime_pop') for (let y = 0; y < H; y += 4) for (let x = (Math.floor(y / 4) % 2) * 2; x < W; x += 4) r.set(x, y, mix(paper, band, 0.3));
  if (style === 'cyber_neon') {
    r.frame(2, 2, W - 4, H - 4, band); r.frame(4, 4, W - 8, H - 8, th.accent2);
    for (let k = 0; k < 6; k++) r.rect(W - 4, 10 + Math.floor((k * (H - 20)) / 5), 3, 1, th.accent2);
  } else { r.frame(2, 2, W - 4, H - 4, band); r.frame(4, 4, W - 8, H - 8, mix(band, paper, 0.5)); }
  if (style === 'cinema_classico') {
    const film = hx('2a2028'); r.rect(1, 1, 8, H - 2, film);
    for (let y = 4; y < H - 6; y += 8) { r.rect(3, y, 4, 4, paper); for (const [dx, dy] of [[0, 0], [3, 0], [0, 3], [3, 3]]) r.set(3 + dx, y + dy, film); }
  } else if (style === 'natal_ouro') { for (let x = 8; x < W - 8; x += 12) { r.set(x, 2, th.gold); r.set(x, 4, WHITE); r.set(x, H - 3, th.gold); r.set(x, H - 5, WHITE); } }
  else if (style === 'terror_gotico') {
    const cr = dk(paper, 0.55);
    [[6, H - 6], [W - 40, 5], [W - 8, H - 20]].forEach(([x, y], k) => {
      for (let st = 0; st < 12; st++) { x += hh(k, st, 6) % 3 ? 1 : x > 2 ? -1 : 1; y += y > Math.floor(H / 2) ? -1 : 1; r.set(x, y, cr); }
    });
  }
}
function cyberChamfer(r, W, H, n = 5) { for (let i = 0; i < n; i++) for (let j = 0; j < n - i; j++) for (const [x, y] of [[i, j], [W - 1 - i, j], [i, H - 1 - j], [W - 1 - i, H - 1 - j]]) r.p[y][x] = null; }
// Só complementa receitas sem cenário. O tema, o céu e as silhuetas escolhidos pelo usuário têm prioridade.
const STORY_SCENES = [
    [["ÓRBITA","GALÁXIA","ESTRELAS","ESPAÇO","LUNAR","COSMOS","NAVE","PLANETA","ORBITA","GALAXIA","ESPACO"],{"sky":["#100925","#372169","#b163bc"],"celestial":{"type":"planetas","x":0.67,"y":0.34},"weather":"estrelas","skyFx":["galaxia"],"silhouettes":["espaco","nave"]}],
    [["PRAIA","MAR","MARÉ","ILHA","NAVIO","OCEANO","VERÃO","PIRATA"],{"sky":["#281849","#833d69","#ffb45a"],"ground":"#193461","celestial":{"type":"sol_poente","x":0.69,"y":0.55},"weather":"estrelas","skyFx":["nuvens"],"silhouettes":["oceano","passaros"]}],
    [["ESTRADA","CORRIDA","NEON","ASFALTO","PISTA","VELOCIDADE"],{"sky":["#150d39","#4b256e","#d86a89"],"ground":"#1e1537","celestial":{"type":"lua_cheia","x":0.72,"y":0.32},"weather":"neon_rain","skyFx":["nuvens"],"silhouettes":["cidade_cyber","estrada_farois"]}],
    [["BOSQUE","FLORESTA","CABANA","VAGA-LUMES","TRILHA","ACAMPAMENTO"],{"sky":["#0b1536","#205577","#79d091"],"ground":"#123440","celestial":{"type":"lua_cheia","x":0.72,"y":0.34},"weather":"vaga_lumes","skyFx":["aurora"],"silhouettes":["montanhas","floresta_pinheiros","cabana_luzes"]}],
    [["NEVE","NATAL","INVERNO","GELO"],"natal"],
    [["TERROR","FANTASMA","SOMBRA","VAMPIRO","MANSÃO"],"terror"],
    [["DRAGÃO","CASTELO","REINO","MAGIA","LENDA","RPG"],"rpg_pergaminho"],
    [["TEMPLO","SAKURA","CEREJEIRAS","ANIME","QUIOTO","KYOTO"],"anime_pop"],
    [["MASMORRA","CALABOUÇO","CATACUMBA","SUBSOLO"],{"weather":"vaga_lumes","silhouettes":["masmorra"]}]
];
function sceneForPrint(rec, style) {
  if (style === 'cinema_classico' && !['natal', 'terror'].includes(rec.theme) && rec.tool !== 'curtain') {
    const words = new Set(cleanText(rec.title || '').split(/[^A-ZÀ-Ü-]+/));
    const found = STORY_SCENES.find(([tags]) => tags.some(t => words.has(t)));
    if (found) return typeof found[1] === 'string' ? STYLE_SCENES[found[1]] || DEFAULT_SCENES[found[1]] : found[1];
  }
  return STYLE_SCENES[style] || {};
}

function background2(rec, assets, w, h, th, style, darkImg = 0.3) {
  const img = (assets || {}).backgroundImage;
  if ((rec.background === 'image' || rec.background === 'imagem') && img)
    return pixelizeImage(img, { width: w, height: h, theme: th.name, paletteMode: 'adaptive', paletteSize: 28, darken: darkImg * 0.5, tint: toHex(th.dark), tintStrength: 0.12,
      sampling: 'average', contrast: 1.12, saturation: 1.15, sharpen: 0.4, vignette: 0.5, ditherStrength: 18 }, th);
  let scn = rec.proceduralScene || {};
  if (!scn.silhouettes?.length && !scn.sky?.length) {
    const defaults = sceneForPrint(rec, style);
    scn = { ...defaults, seed: scn.seed ?? 7,
      ...(scn.skyFx?.length ? { skyFx: scn.skyFx } : {}) };
  }
  return vignette(renderScene(scn, w, h, th), 0.3, th.dark);
}

// ------------------------------------------------------------ carimbo v2 (tinta orgânica + rotação limpa 3-shear)
function trim(r) {
  let x0 = Infinity, x1 = -1, y0 = Infinity, y1 = -1;
  for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) if (r.p[y][x]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return r;
  const o = new Raster(x1 - x0 + 1, y1 - y0 + 1);
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) o.p[y - y0][x - x0] = r.p[y][x];
  return o;
}
export function rotateShear(r, deg) {
  if (!deg) return r.copy();
  const a = RAD(deg), t = -Math.tan(a / 2), s = Math.sin(a);
  const D = Math.ceil(Math.sqrt(r.w * r.w + r.h * r.h)) + 6, o = new Raster(D, D), cx = Math.floor(r.w / 2), cy = Math.floor(r.h / 2), hD = Math.floor(D / 2);
  for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) {
    const c = r.p[y][x]; if (!c) continue;
    const dx = x - cx, dy = y - cy, x1 = dx + R(t * dy), y1 = dy + R(s * x1), x2 = x1 + R(t * y1);
    o.set(x2 + hD, y1 + hD, c);
  }
  return trim(o);
}
// Brasões esmaltados. A mesma matriz vira impressão monocromática no carimbo postal.
const CRESTS = {
  "cinema_classico": ["...11111...",".114434511.","14443444331","13333333331",".141414141.",".142424241.",".142424241.",".142424241.","..1342431..","..1333331..","...11111..."],
  "natal_ouro": ["1.........1","151.....151","15411.11451",".155515551.","15545154551",".111151111.","...12423...","..14225221.","..12221221.","...121211..","....1.1...."],
  "terror_gotico": ["...1...1...","1..11.11..1","15.11111.51","15515551551","15114541515","51112221115",".511151115.","..5.111.5..",".....5.....",".....2.....","..........."],
  "cyber_neon": ["...........","..111.111..",".154555551.","15515555251","15111553551","15515555551","15551115551","1551...1551","151.....151",".1.......1.","..........."],
  "anime_pop": ["....2.2....","...24242...",".222444222.","24424442442",".244323442.","24443234442",".222323222.","..2442442..",".244424442.","..242.242..","...2...2..."],
  "rpg_pergaminho": [".....1.....","....151....","....1451...","....1451...","....1451...","..1.1451.1.","..13323131.","...11311...","....131....","....151....",".....1....."]
};
function crest(r, style, cx, cy, ink = null) {
  const motif = CRESTS[style];
  const enamel = [null, K, hx('dc3149'), hx('f8b638'), SUN,
    hx(({ natal_ouro: '288965', anime_pop: 'ee94cb', terror_gotico: '9550b1', cyber_neon: '48dfed' })[style] || '70acd4')];
  motif.forEach((line, j) => {
    for (let i = 0; i < 11; i++) if (line[i] !== '.' && !(ink && line[i] === '4')) r.set(cx + i - 5, cy + j - 5, ink || enamel[+line[i]]);
  });
}

// Frisos de um bilhete antigo, papel perfurado e faixa de leitura óptica.
function ticketFoil(r, th, style) {
  const foil = mix(th.ink, th.paper, .38);
  for (const x of [178, 210]) crest(r, style, x, 24);
  for (let i = 0; i < 42; i++) {
    if (i % 7 !== 2) {
      r.set(173 + i, 36, foil);
      r.set(173 + i, 70, foil);
    }
    if ('1011010011010000111010011'[i % 25] === '1') r.rect(173 + i, 98, 1, i % 4 ? 4 : 6, foil);
  }
  for (let y = 13; y <= 99; y += 7) {
    r.rect(163, y, 3, 4, foil);
    r.rect(163, y + 1, 2, 3, th.paper);
  }
}

// É permitido ocupar os lados do passe só se couberem ao lado do código.
function posterFoil(r, th, style, ph, heading, code) {
  const { w, h } = r;
  const gutter = Math.floor((w - textW(heading, 2)) / 2);
  const gold = mix(th.gold, SUN, .28);
  for (const side of [-1, 1]) {
    const edge = side === 1 ? 0 : w - 1, at = x => edge + side * x;
    if (gutter >= 23) {
      crest(r, style, at(13), 12);
      for (const y of [10, 13]) for (let x = 21; x < gutter - 3; x++) r.set(at(x), y, y === 10 ? gold : th.gold);
    }
    for (let i = 5; i <= 22; i++) {
      for (const y of [27 + i, h - ph - i]) {
        r.set(at(5), y, i < 10 ? gold : th.gold);
        if (i % 4 === 1) r.set(at(7), y, gold);
      }
    }
    if (code && textW(code, 2) + 60 > w) continue;
    for (let i = 0; i < 3; i++) {
      const x = 8 + 4 * i;
      for (let j = -i; j <= i; j++) r.set(at(x + Math.abs(j)), h - 13 + j, th.gold);
    }
    if (!code || textW(code, 2) + 78 < w) crest(r, style, at(26), h - 13);
  }
  if (!code) textC(r, w / 2, h - 17, 'KAMIHUB', gold);
}

export function renderStamp(rec) {
  const th = themeOf(rec), col = rec.color ? hx(rec.color) : th.stamp, sc = parseInt(rec.scale || 1, 10) || 1;
  const s = cleanText(rec.text || 'KAMIHUB', 28) || 'KAMIHUB', lines = wrap(s, 14, 2);
  const tw = Math.max(...lines.map((l) => textW(l, sc))), padd = 5 + sc, w = tw + 2 * padd + 12, h = lines.length * 9 * sc + 2 * padd - sc;
  const r = new Raster(w, h);
  r.frame(0, 0, w, h, col, 2);
  for (const [x, y] of [[0, 0], [w - 1, 0], [0, h - 1], [w - 1, h - 1]]) r.p[y][x] = null;
  for (let i = 4; i < w - 4; i++) if (i % 2 === 0) { r.set(i, 3, col); r.set(i, h - 4, col); }
  for (let j = 4; j < h - 4; j++) if (j % 2 === 0) { r.set(3, j, col); r.set(w - 4, j, col); }
  lines.forEach((l, k) => textC(r, w / 2, padd - sc + k * 9 * sc, l, col, sc));
  for (const sx of [7, w - 8]) {
    const sy = Math.floor(h / 2);
    for (let dy = -4; dy <= 4; dy++) {
      const dx = Math.floor((4 - Math.abs(dy)) * .75);
      r.set(sx - dx, sy + dy, col);
      r.set(sx + dx, sy + dy, col);
    }
    r.set(sx, sy, mix(col, SUN, .38));
    if (sc >= 2) {
      r.rect(sx, sy - 8, 1, 3, col);
      r.rect(sx, sy + 6, 1, 3, col);
    }
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!r.p[y][x]) continue;
    // A patina acompanha o aro. A área das letras nunca perde tinta.
    const edge = Math.min(x, y, w - 1 - x, h - 1 - y);
    if (edge > 3) continue;
    const foil = (x + y * 2) % 31;
    const ink = foil < 3 ? mix(col, SUN, 0.56) : (x + y < w / 2 ? mix(col, SUN, .2) : mix(col, SHADE, .25));
    r.p[y][x] = edge === 0 && foil > 23 ? withA(ink, 150) : ink;
  }
  return rotateShear(r, (rec.angle != null ? +rec.angle : -8) || 0);
}

// ------------------------------------------------------------ ingresso v2 (224x112)
function placeStamp(r, stamp, x, y, ink) {
  // Recorta o papel de suporte seguindo o giro do carimbo, sem apagar as letras.
  const c = hx(ink), paper = c[0] * 3 + c[1] * 6 + c[2] < 1400 ? SUN : K;
  for (let j = 0; j < stamp.h; j++) {
    const line = stamp.p[j], first = line.findIndex(Boolean);
    if (first < 0) continue;
    let last = line.length - 1;
    while (!line[last]) last--;
    r.rect(x + first, y + j, last - first + 1, 1, paper);
  }
  r.paste(stamp, x, y);
}
export function renderTicket(rec, assets = null) {
  const style = frameStyle(rec), th = theme2(rec, style), W = 224, H = 112, SX = 168, AX = 11, AY = 9, AW = SX - 18, AH = H - 18;
  const r = new Raster(W, H); r.rect(0, 0, W, H, th.paper);
  styleMargin(r, W, H, style, th);
  ticketFoil(r, th, style);
  const art = background2(rec, assets, AW, AH, th, style);
  styleArtFx(art, style, th);
  r.paste(art, AX, AY); r.frame(AX - 1, AY - 1, AW + 2, AH + 2, K);
  styleCorners(r, AX - 1, AY - 1, AW + 2, AH + 2, style, th);
  for (let y = 7; y < H - 7; y += 3) { r.set(SX, y, th.ink); r.set(SX, y + 1, th.ink); }
  const tl = wrap(rec.title || 'SESSÃO KAMIHUB', Math.floor((AW - 14) / 8), 2), sl = wrap(rec.subtitle || '', 26, 2);
  const bw = Math.max(...tl.map((l) => textW(l, 2)), ...sl.map((l) => textW(l))) + 9;
  textBox(r, AX + 2, AY + 2, bw, tl.length * 18 + sl.length * 9 + 4, th.dark);
  let y = AY + 3;
  for (const l of tl) { textS(r, AX + 6, y, l, th.text, 2); y += 18; }
  for (const l of sl) { textS(r, AX + 6, y, l, th.gold); y += 9; }
  const parts = rec.participants || [];
  if (parts.length) {
    const pl = wrap(parts.join(' + '), 16, 1)[0];
    textBox(r, AX + 2, AY + AH - 14, textW(pl) + 19, 12, th.dark);
    icon(r, 'pessoas', AX + 5, AY + AH - 12, th.gold, th);
    textS(r, AX + 15, AY + AH - 13, pl, WHITE);
  }
  const cx = (SX + W - 5) / 2, numC = style !== 'terror_gotico' && style !== 'cyber_neon' ? th.band : th.gold;
  textC(r, cx, 8, 'ADMITE', th.ink);
  textC(r, cx, 14, String(parseInt(rec.admit || 2, 10)), numC, 3);
  let yy = 38; const dl = wrap(rec.date || '', 9, 2);
  if (dl.length) { icon(r, 'calendario', SX + 4, yy + 2, th.ink, th); for (const l of dl) { text(r, SX + 14, yy, l, th.ink); yy += 9; } }
  if (rec.duration) { icon(r, 'relogio', SX + 4, 60, th.ink, th); text(r, SX + 14, 59, wrap(rec.duration, 8, 1)[0], th.ink); }
  const rating = +rec.rating || 0;
  if (rating > 0) { drawRating(r, SX + 6, 76, rating, th.gold, mix(th.paper, K, 0.45)); textC(r, cx, 87, fmt1(rating) + '/5', numC); }
  const st = rec.stamp || {};
  if (st.text) {
    const color = st.color || toHex(style !== 'cyber_neon' ? th.band : th.accent2);
    const s = renderStamp({ ...st, theme: th.name, color, scale: 1 });
    placeStamp(r, s, AX + AW - s.w - 3, AY + AH - s.h - 3, color);
  }
  for (let y2 = 7; y2 < H - 5; y2 += 6) { carve(r, W, y2 + 0.5, 2.3); if (style !== 'cinema_classico') carve(r, 0, y2 + 0.5, 2.3); }
  carve(r, SX + 0.5, 0, 4.5); carve(r, SX + 0.5, H, 4.5);
  if (style === 'cyber_neon') cyberChamfer(r, W, H);
  return outline(pad(r));
}

// ------------------------------------------------------------ cartão postal v2 (224x150)
const POST_STRIPES = { cinema_classico: ['band', 'accent2', 'paper'], natal_ouro: ['band', 'accent2', 'gold'], terror_gotico: ['band', 'dark', 'accent2'], cyber_neon: ['band', 'dark', 'accent2'], anime_pop: ['band', 'paper', 'accent2'] };
export function renderPostcard(rec, assets = null) {
  const style = frameStyle(rec), th = theme2(rec, style), W = 224, H = 150;
  const r = new Raster(W, H); r.rect(0, 0, W, H, th.paper);
  if (style === 'rpg_pergaminho') styleMargin(r, W, H, style, th);
  else {
    stationery(r, th);
    const ks = POST_STRIPES[style];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (x < 5 || y < 5 || x >= W - 5 || y >= H - 5) r.p[y][x] = th[ks[Math.floor((x + y) / 4) % 3]];
    r.frame(5, 5, W - 10, H - 10, mix(th.band, th.paper, 0.5));
  }
  const AX = 10, AY = 10, AW = 112, AH = 130;
  const art = background2(rec, assets, AW, AH, th, style); styleArtFx(art, style, th);
  r.paste(art, AX, AY); r.frame(AX - 1, AY - 1, AW + 2, AH + 2, K);
  styleCorners(r, AX - 1, AY - 1, AW + 2, AH + 2, style, th);
  const tl = wrap(rec.title || 'KAMIHUB', 12, 3);
  textBox(r, AX + 2, AY + 2, Math.max(...tl.map((l) => textW(l, 2))) + 9, tl.length * 18 + 3, th.dark);
  let y = AY + 3;
  for (const l of tl) { textS(r, AX + 6, y, l, th.text, 2); y += 18; }
  const pm = withA(th.ink, 170);
  crest(r, style, 168, 28, th.ink);
  crest(r, style, 204, 132);
  for (let x = 130; x < 152; x++) {
    const y = 28 - Math.floor((x - 130) / 4);
    r.set(x, y, pm);
    if (x % 4 === 1) r.set(x + 1, y - 2, pm);
  }
  for (let a = 0; a < 360; a += 4) for (const rr of [12, 10]) { const x = R(168 + rr * Math.cos(RAD(a))), yy = R(28 + rr * Math.sin(RAD(a))); if (x < 184) r.set(x, yy, pm); }
  for (let k = 0; k < 3; k++) for (let x = 130; x < 180; x++) r.set(x, 46 + k * 4 + R(1.5 * Math.sin(x / 3)), pm);
  const sel = new Raster(30, 36); sel.rect(0, 0, 30, 36, style !== 'terror_gotico' && style !== 'cyber_neon' ? hx('fffbf0') : hx('e8dcc0'));
  for (let i = 1; i < 36; i += 3) { carve(sel, 0, i + 0.5, 1.2); carve(sel, 30, i + 0.5, 1.2); }
  for (let i = 1; i < 30; i += 3) { carve(sel, i + 0.5, 0, 1.2); carve(sel, i + 0.5, 36, 1.2); }
  const ps = rec.proceduralScene || {};
  sel.paste(renderScene(ps.silhouettes?.length || ps.sky?.length ? ps : sceneForPrint(rec, style), 24, 24, th), 3, 3); sel.frame(3, 3, 24, 24, K);
  textC(sel, 15, 26, 'KH', th.band, 1);
  r.paste(outline(sel), 186, 10);
  y = 64;
  for (const l of wrap(rec.subtitle || '', 21, 3)) { text(r, 130, y, l, th.ink); y += 10; }
  for (const yy of [72, 82, 92]) for (let x = 130; x < 214; x += 2) r.set(x, yy, mix(th.paper, th.ink, 0.35));
  if (rec.date) { icon(r, 'calendario', 130, 102, th.ink, th); text(r, 141, 101, wrap(rec.date, 18, 1)[0], th.ink); }
  const parts = rec.participants || [];
  if (parts.length) { icon(r, 'pessoas', 130, 114, th.band, th); text(r, 141, 113, wrap('DE ' + parts.join(' + '), 18, 1)[0], style !== 'terror_gotico' ? th.band : th.ink); }
  const rating = +rec.rating || 0;
  if (rating > 0) { drawRating(r, 131, 128, rating, th.gold, mix(th.paper, K, 0.45)); text(r, 174, 128, fmt1(rating), th.ink); }
  const st = rec.stamp || {};
  if (st.text) {
    const color = st.color || toHex(style !== 'cyber_neon' ? th.band : th.accent2);
    const s = renderStamp({ ...st, theme: th.name, color, scale: 1 });
    placeStamp(r, s, AX + AW - s.w - 2, AY + AH - s.h - 2, color);
  }
  if (style === 'cyber_neon') cyberChamfer(r, W, H);
  return outline(pad(r));
}

// ------------------------------------------------------------ pôster v2 (135x240 ou 160x160)
export function renderInvitePoster(rec, assets = null) {
  const style = frameStyle(rec), th = theme2(rec, style);
  const [W, H] = rec.format === 'quadrado' ? [160, 160] : [135, 240];
  const r = background2(rec, assets, W, H, th, style, 0.3);
  styleArtFx(r, style, th);
  const ph = H > W || (rec.date ? 1 : 0) + (rec.lines || []).length > 2 ? 66 : 48;
  for (let y = H - ph - 4; y < H - ph; y++) for (let x = 0; x < W; x++) if ((x + y) % 2 === 0 || y >= H - ph - 2) r.set(x, y, mix(r.get(x, y), th.dark, 0.5));
  r.rect(0, H - ph, W, ph, th.dark); r.rect(0, H - ph, W, 1, th.band); r.rect(0, H - ph + 1, W, 1, K);
  r.frame(0, 0, W, H, K); r.frame(1, 1, W - 2, H - 2, th.band, 2); r.frame(3, 3, W - 6, H - 6, K);
  r.rect(4, 4, W - 8, 17, th.band); r.rect(4, 4, W - 8, 1, mix(th.band, WHITE, 0.4)); r.rect(4, 21, W - 8, 1, K);
  const heading = wrap(rec.header || 'CONVITE', Math.floor((W - 14) / 8), 1)[0];
  posterFoil(r, th, style, ph, heading, rec.code);
  textC(r, W / 2, 5, heading, WHITE, 2, true);
  if (style === 'natal_ouro') { for (let x = 4; x < W - 4; x++) for (let yy = 22; yy < 22 + R(1.5 + 1.5 * Math.sin(x / 3)); yy++) r.set(x, yy, WHITE); }
  else if (style === 'terror_gotico') { for (let x = 7; x < W - 6; x += 7) { const ln = 2 + ((x * 7) % 6); r.rect(x, 22, 1, ln, hx('a01828')); r.set(x, 22 + ln, hx('e8303a')); } }
  else if (style === 'cyber_neon') r.rect(4, 22, W - 8, 1, th.accent2);
  styleCorners(r, 4, 22, W - 8, H - ph - 22, style, th);
  // Rodapé de marquise. Os rebites ficam fora da área dos títulos.
  for (let x = 6; x < W - 6; x += 6) {
    const bulb = x % 12 === 0 ? th.gold : mix(th.gold, th.dark, .52);
    r.set(x, H - ph, bulb);
    r.set(x, H - 3, bulb);
  }
  for (let x = 8; x < W - 8; x++) {
    const d = (x + 9) % 40;
    if (d < 10) r.set(x, 1, mix(th.band, SUN, d < 3 ? .66 : .26));
  }
  const title = rec.title || 'SESSÃO KAMIHUB';
  let tl, tsc;
  if ([...title].length * 12 - 3 <= W - 16) { tl = [title]; tsc = 3; } else { tl = wrap(title, Math.floor((W - 14) / 8), 3); tsc = 2; }
  const sl = wrap(rec.subtitle || '', Math.floor((W - 14) / 4), 3);
  if (tl.length * 9 * tsc + sl.length * 9 + 36 > H - ph) { tsc = 1; tl = wrap(title, Math.floor((W - 14) / 4), 3); }
  const bw = Math.max(...tl.map((l) => textW(l, tsc)), ...sl.map((l) => textW(l))) + 10, bh = tl.length * 9 * tsc + sl.length * 9 + 6;
  textBox(r, R(W / 2 - bw / 2), 30, bw, bh, th.dark);
  let y = 33;
  for (const l of tl) { textC(r, W / 2, y, l, th.text, tsc, true); y += 9 * tsc; }
  for (const l of sl) { textC(r, W / 2, y, l, th.gold, 1, true); y += 9; }
  y = H - ph + 6;
  if (rec.date) {
    const dt = wrap(rec.date, Math.floor((W - 24) / 4), 1)[0], tw = textW(dt) + 11, x0 = R(W / 2 - tw / 2);
    icon(r, 'calendario', x0, y + 1, th.gold, th); text(r, x0 + 11, y, dt, th.gold); y += 11;
  }
  for (const l of (rec.lines || []).slice(0, 3)) { textC(r, W / 2, y, wrap(l, Math.floor((W - 10) / 4), 1)[0], th.text, 1); y += 9; }
  if (rec.code) {
    const cw = textW(rec.code, 2) + 12, cx = R(W / 2 - cw / 2), cy = H - 20;
    r.rect(cx, cy, cw, 14, K); r.rect(cx + 1, cy + 1, cw - 2, 12, th.band); r.rect(cx + 2, cy + 2, cw - 4, 10, mix(th.dark, K, 0.3));
    textC(r, W / 2, cy - 1, rec.code, th.gold, 2);
  }
  return r;
}

// ------------------------------------------------------------ cortina v2
export function renderPrivacyCurtain(rec, assets = null) {
  const style = frameStyle(rec), th = theme2(rec, style), W = 160, H = 90, BAND = 22;
  const r = new Raster(W, H), sc = background2(rec, assets, W, H - BAND, th, style, 0.25);
  for (let y = 0; y < H - BAND; y++) for (let x = 0; x < W; x++) {
    const d = Math.sqrt(((x - W / 2) / (W * 0.35)) ** 2 + ((y - (H - BAND) * 0.6) / ((H - BAND) * 0.7)) ** 2);
    if (d < 1 && (x + y) % 2 === 0) sc.p[y][x] = mix(sc.p[y][x], hx('fff0d0'), 0.12 * (1 - d));
  }
  r.paste(sc);
  r.rect(0, H - BAND, W, BAND, th.dark); r.rect(0, H - BAND, W, 1, th.gold); r.rect(0, H - BAND + 1, W, 1, K);
  const cb = (rec.colors || {}).band ? th.band : hx(DRAPE[style]);
  const velvet = mix(cb, SHADE, .65);
  const tones = [mix(cb, SUN, .4), mix(cb, SUN, .17), cb, mix(cb, SHADE, .28), velvet, mix(velvet, K, .42)];
  const D = new Raster(W, H), tie = 32;
  for (let y = 0; y < H - BAND; y++) {
    const sv = Math.sin((Math.min(y, 62) / 62) * Math.PI), wd = R(28 - 12 * sv), bend = R(4 * sv);
    for (let x = 0; x < wd; x++) {
      if (style === 'terror_gotico' && y > H - BAND - 8 && hh(x, y, 8) % 5 === 0) continue;
      const fold = (x + bend) % 6;
      const glint = (fold === 2 || fold === 4) && BAYER[y & 1][x & 1] < 2;
      const col = tones[glint ? fold - 1 : fold];
      D.set(x, y, col);
      D.set(W - 1 - x, y, mix(col, SHADE, .14));
    }
    if (style === 'cyber_neon' && wd > 0) { D.set(wd - 1, y, hx('3ae8ff')); D.set(W - wd, y, hx('ff3ad0')); }
  }
  const wd = R(28 - 12 * Math.sin((tie / 62) * Math.PI));
  for (const side of [0, 1]) {
    const x0 = side === 0 ? 0 : W - wd;
    D.rect(x0, tie, wd, 2, th.gold); D.rect(x0, tie, wd, 1, mix(th.gold, WHITE, 0.5));
    const tx = side === 0 ? wd - 2 : W - wd;
    D.rect(tx, tie + 2, 2, 5, th.gold); D.rect(tx, tie + 7, 2, 1, dk(th.gold, 0.7));
  }
  D.rect(0, 0, W, 8, tones[2]); D.rect(0, 0, W, 1, tones[0]); D.rect(0, 2, W, 1, tones[1]);
  for (let x = 6; x < W; x += 12) { D.ell(x, 8, 6.5, 3.5, tones[2]); D.ell(x - 1, 7.5, 4, 2, tones[1]); }
  D.rect(0, 6, W, 1, th.gold);
  for (let x = 6; x < W; x += 12) {
    D.rect(x, 10, 1, 5, th.gold);
    D.rect(x - 1, 12, 3, 2, th.gold);
    D.set(x, 12, SUN);
    D.set(x - 1, 13, mix(th.gold, SHADE, .45));
    D.set(x, 6, WHITE);
  }
  r.paste(outline(D));
  return r;
}

// ------------------------------------------------------------ validador v2
Object.assign(SPECS.sprite, {
  mode: ['enum', ['rows', 'modular'], ''], species: ['enum', SPECIES, ''], expression: ['enum', EXPRESSIONS, ''], hat: ['enum', HATS, 'nenhum'], accessory: ['enum', ACCESSORIES, 'nenhum'],
  colors: ['obj', Object.fromEntries(['primary', 'secondary', 'accent', 'eyes', 'bg', 'hat', 'accessory'].map((k) => [k, ['hex']]))],
  frame: ['enum', AV_FRAMES, 'nenhum'], bgStyle: ['enum', BG_STYLES, 'transparente'] });
for (const t of ['ticket', 'postcard', 'poster', 'curtain']) SPECS[t].frameStyle = ['enum', FRAME_STYLES, ''];
Object.assign(SPECS.pixelize, { paletteMode: ['enum', ['adaptive', 'theme'], 'adaptive'], paletteSize: ['int', 2, 64, 24], contrast: ['num', 0.5, 2, 1.12], saturation: ['num', 0, 2, 1.15],
  sharpen: ['num', 0, 2, 0.4], vignette: ['num', 0, 1, 0], ditherStrength: ['int', 0, 96, 20], sampling: ['enum', ['nearest', 'average'], 'average'] });
Object.assign(ALIASES, { especie: 'species', expressao: 'expression', chapeu: 'hat', acessorio: 'accessory', moldura: 'frame', fundo: 'bgStyle', estiloMoldura: 'frameStyle', modo: 'mode' });
/** Aceita objeto ou string (com ou sem ```json). Nunca lança exceção; retorna { ok, tool, recipe, warnings }. */
export function validateRecipe(input) {
  const v = validateRecipeV1(input), rec = v.recipe;
  if (v.tool === 'sprite') {
    if (rec.mode === 'modular' || (rec.mode !== 'rows' && rec.species)) { rec.mode = 'modular'; rec.size = Math.max(32, rec.size); if (!rec.species) rec.species = 'gato'; }
    else {
      rec.mode = 'rows';
      if (rec.size > 32) { v.warnings.push('Grades livres aceitam 16 ou 32 px.'); rec.size = 32; }
    }
  }
  return v;
}
export const AVATAR_PARTS = { species: SPECIES, expression: EXPRESSIONS, hat: HATS, accessory: ACCESSORIES, frame: AV_FRAMES, bgStyle: BG_STYLES };

// ------------------------------------------------------------ presets v2
const av = (sp, ex, ht, ac, bgs, fr, cols = {}) => ({ tool: 'sprite', mode: 'modular', species: sp, expression: ex, hat: ht, accessory: ac, bgStyle: bgs, frame: fr, colors: cols, scales: [1, 4, 8] });
const OF2_SCENE = { sky: ['#0e0408', '#2a0a10', '#5a1018', '#8a1020'], horizon: 0.66, celestial: { type: 'lua_sangue', x: 0.72, y: 0.24 }, skyFx: ['nuvens'], weather: 'neblina', intensity: 0.55,
  silhouettes: ['estrada_farois', 'milharal', 'espantalho', 'passaros', 'olhos'], seed: 23 };
const ANIME_SCENE = { ...STYLE_SCENES.anime_pop, seed: 11 }, CYBER_SCENE = { ...STYLE_SCENES.cyber_neon, seed: 5 }, RPG_SCENE = { ...STYLE_SCENES.rpg_pergaminho, seed: 9 };
const NATAL_SCENE = { skyFx: ['aurora'], celestial: { type: 'lua_cheia', x: 0.2, y: 0.2 }, weather: 'neve', intensity: 0.6, silhouettes: ['montanhas_nevadas', 'floresta_pinheiros', 'cabana_luzes'], seed: 3 };
Object.assign(PRESETS, {
  v2_avatar_gato_astronauta: av('gato', 'olhos_brilhando', 'capacete_astronauta', 'estrelinhas', 'noite_estrelada', 'estrelas', { primary: '#a070e8', secondary: '#f0e0ff', accent: '#6a3ab0' }),
  v2_avatar_pinguim_mago: av('pinguim', 'assustado', 'chapeu_mago', 'estrelinhas', 'aurora', 'pergaminho'),
  v2_avatar_raposa_gamer: av('raposa', 'determinado', 'fone_gamer', 'controle_game', 'cyber_grid', 'neon', { hat: '#3ae8ff' }),
  v2_avatar_vampiro: av('vampiro', 'sorriso_vampiro', 'nenhum', 'capa_vampiro', 'lua_sangue', 'sangue_terror'),
  v2_avatar_dragao: av('dragao', 'feliz', 'coroa', 'aura_fogo', 'gradiente', 'ouro_natal', { bg: '#5a1018' }),
  v2_avatar_coelho_natalino: av('coelho', 'apaixonado', 'gorro_natal', 'cachecol', 'noite_estrelada', 'ouro_natal'),
  v2_avatar_robo_cyberpunk: av('robo', 'oculos_escuros', 'nenhum', 'aura_gelo', 'cyber_grid', 'neon', { primary: '#5a5a7a', accent: '#ff3ad0', eyes: '#ff3ad0' }),
  v2_avatar_creeper: av('creeper', 'misterioso', 'nenhum', 'espada', 'gradiente', 'pergaminho', { bg: '#2a5a3a' }),
  v2_avatar_gato_vampiro: av('gato', 'sorriso_vampiro', 'chifres', 'asas_morcego', 'lua_sangue', 'nenhum', { primary: '#3a3048', secondary: '#6a5a7a', accent: '#2a2030', eyes: '#e8303a' }),
  v2_ingresso_olhos_famintos: { tool: 'ticket', theme: 'terror', frameStyle: 'terror_gotico', title: 'Olhos Famintos', subtitle: 'Ele volta a cada 23 primaveras...', date: 'Sex 13/12 23h', duration: '1h30',
    participants: ['Kai', 'Lia'], rating: 4.5, admit: 2, stamp: { text: 'Sessão Maldita', color: '#e8303a', angle: -9 }, proceduralScene: OF2_SCENE },
  v2_ingresso_anime: { tool: 'ticket', theme: 'neutro', frameStyle: 'anime_pop', title: 'Noite das Cerejeiras', subtitle: 'Maratona de anime até de manhã!', date: 'Sab 14/12 20h', duration: '24 ep',
    participants: ['Kai', 'Lia'], rating: 5, admit: 2, stamp: { text: 'Chorei', color: '#ff5aa8', angle: 8 }, proceduralScene: ANIME_SCENE },
  v2_ingresso_cyberpunk: { tool: 'ticket', theme: 'neutro', frameStyle: 'cyber_neon', title: 'Neon Tóquio 2099', subtitle: 'Co-op noturno na chuva de neon', date: 'Dom 15/12 22h', duration: '3h',
    participants: ['Kai', 'Lia'], rating: 4, admit: 2, stamp: { text: 'Zerei!', angle: -7 }, proceduralScene: CYBER_SCENE },
  v2_ingresso_rpg: { tool: 'ticket', theme: 'neutro', frameStyle: 'rpg_pergaminho', title: 'A Lenda do Dragão', subtitle: 'Campanha épica de sexta à noite', date: 'Sex 20/12 19h', duration: '5h',
    participants: ['Kai', 'Lia'], rating: 4.5, admit: 2, stamp: { text: 'Maratona', color: '#6e4020', angle: 6 }, proceduralScene: RPG_SCENE },
  v2_ingresso_natal: { tool: 'ticket', theme: 'natal', frameStyle: 'natal_ouro', title: 'Esqueceram de Mim', subtitle: 'Maratona de Natal na lareira!', date: 'Qua 24/12 20h', duration: '1h43',
    participants: ['Kai', 'Lia'], rating: 5, admit: 2, stamp: { text: 'Natal!', angle: 8 }, proceduralScene: NATAL_SCENE },
  v2_ingresso_cinema: { tool: 'ticket', theme: 'neutro', frameStyle: 'cinema_classico', title: 'Noite no Mar', subtitle: 'Sessão a dois com a lua cheia', date: 'Ter 17/12 21h', duration: '2h05',
    participants: ['Kai', 'Lia'], rating: 4, admit: 2, stamp: { text: 'Assistido', angle: -6 },
    proceduralScene: { celestial: { type: 'lua_cheia', x: 0.7, y: 0.22 }, skyFx: ['nuvens'], weather: 'estrelas', intensity: 0.6, horizon: 0.6, silhouettes: ['oceano', 'passaros'], seed: 4 } },
  v2_cartao_olhos_famintos: { tool: 'postcard', theme: 'terror', frameStyle: 'terror_gotico', title: 'Olhos Famintos', subtitle: 'Sobrevivemos à estrada do milharal juntos!', date: 'Sexta 13 de dezembro',
    participants: ['Kai', 'Lia'], rating: 4.5, stamp: { text: 'Sobrevivi', color: '#e8303a', angle: 10 }, proceduralScene: OF2_SCENE },
  v2_cartao_anime: { tool: 'postcard', theme: 'neutro', frameStyle: 'anime_pop', title: 'Viagem a Kyoto', subtitle: 'Templo, cerejeiras e pôr do sol no anime!', date: 'Sab 14/12',
    participants: ['Kai', 'Lia'], rating: 5, stamp: { text: 'Plot Twist', color: '#a050e0', angle: -8 }, proceduralScene: ANIME_SCENE },
  v2_cartao_rpg: { tool: 'postcard', theme: 'neutro', frameStyle: 'rpg_pergaminho', title: 'A Lenda do Dragão', subtitle: 'Derrotamos o dragão do castelo!', date: 'Sex 20/12',
    participants: ['Kai', 'Lia'], rating: 4.5, stamp: { text: 'Zerei!', color: '#6e4020', angle: 9 }, proceduralScene: RPG_SCENE },
  v2_cartao_natal: { tool: 'postcard', theme: 'natal', frameStyle: 'natal_ouro', title: 'Feliz Natal', subtitle: 'Chocolate quente e filme na cabana!', date: '24 de dezembro',
    participants: ['Kai', 'Lia'], rating: 5, stamp: { text: 'Natal!', angle: -8 }, proceduralScene: NATAL_SCENE },
  v2_poster_olhos_famintos: { tool: 'poster', theme: 'terror', frameStyle: 'terror_gotico', header: 'Convite', title: 'Maratona de Terror', subtitle: 'Olhos Famintos 1, 2 e 3', date: 'Sex 13/12 · 22h',
    lines: ['Traga pipoca e coragem', 'Sessão Maldita'], code: 'E5YGY9', format: 'vertical', proceduralScene: OF2_SCENE },
  v2_poster_cyberpunk: { tool: 'poster', theme: 'neutro', frameStyle: 'cyber_neon', header: 'Co-op', title: 'Neon 2099', subtitle: 'Noite de jogatina na cidade neon', date: 'Dom 15/12 · 22h',
    lines: ['Controle liberado', 'Latência zero'], code: 'N30N99', format: 'vertical', proceduralScene: CYBER_SCENE },
  v2_poster_rpg: { tool: 'poster', theme: 'neutro', frameStyle: 'rpg_pergaminho', header: 'Aventura', title: 'A Lenda do Dragão', subtitle: 'Sessão de RPG épica', date: 'Sex 20/12 · 19h',
    lines: ['Traga seu dado d20'], code: 'DRAG0N', format: 'vertical', proceduralScene: RPG_SCENE },
  v2_poster_anime_quadrado: { tool: 'poster', theme: 'neutro', frameStyle: 'anime_pop', header: 'Anime!', title: 'Sakura', subtitle: 'Maratona de anime a dois', date: 'Sab 14/12 · 20h',
    lines: ['Templo + cerejeiras'], code: 'SAKURA', format: 'quadrado', proceduralScene: ANIME_SCENE },
  v2_poster_natal_quadrado: { tool: 'poster', theme: 'natal', frameStyle: 'natal_ouro', title: 'Noite de Natal', subtitle: 'Chocolate quente + filme', date: '24/12 · 21h',
    lines: ['Sala Cinema a Dois'], code: 'NATAL1', format: 'quadrado', proceduralScene: NATAL_SCENE },
  v2_poster_espaco: { tool: 'poster', theme: 'neutro', frameStyle: 'cinema_classico', header: 'Sessão', title: 'Além das Estrelas', subtitle: 'Ficção científica a dois', date: 'Qui 19/12 · 21h',
    lines: ['Sala Cinema a Dois'], code: 'ESPAC0', format: 'vertical',
    proceduralScene: { sky: ['#05030e', '#0e0a2a', '#1a1040', '#2a1a5a'], celestial: { type: 'planetas', x: 0.66, y: 0.3 }, skyFx: ['galaxia'], weather: 'estrelas', intensity: 0.9, silhouettes: ['espaco', 'nave'], seed: 8 } },
  v2_cortina_cinema: { tool: 'curtain', theme: 'neutro', frameStyle: 'cinema_classico', proceduralScene: { silhouettes: ['sala_cinema'], seed: 2 } },
  v2_cortina_terror: { tool: 'curtain', theme: 'terror', frameStyle: 'terror_gotico',
    proceduralScene: { sky: ['#0e0408', '#1a0a14', '#2a0a10', '#5a1018'], celestial: { type: 'lua_sangue', x: 0.5, y: 0.22 }, skyFx: ['nuvens'], weather: 'neblina', intensity: 0.6, silhouettes: ['mansao_assombrada', 'cemiterio', 'morcegos'], seed: 13 } },
  v2_cortina_natal: { tool: 'curtain', theme: 'natal', frameStyle: 'natal_ouro', proceduralScene: NATAL_SCENE },
  v2_cortina_cyber: { tool: 'curtain', theme: 'neutro', frameStyle: 'cyber_neon', proceduralScene: CYBER_SCENE },
  v2_cortina_masmorra: { tool: 'curtain', theme: 'neutro', frameStyle: 'rpg_pergaminho', proceduralScene: { silhouettes: ['masmorra'], seed: 6 } },
  v2_carimbo_sessao_maldita: { tool: 'stamp', theme: 'terror', text: 'Sessão Maldita', color: '#e8303a', angle: -10, scale: 2 },
  v2_carimbo_zerei: { tool: 'stamp', theme: 'neutro', text: 'Zerei!', color: '#2aa840', angle: 7, scale: 2 },
  v2_carimbo_plot_twist: { tool: 'stamp', theme: 'neutro', text: 'Plot Twist', color: '#a050e0', angle: -5, scale: 2 },
  v2_carimbo_corre_creeper: { tool: 'stamp', theme: 'terror', text: 'Corre do Creeper', color: '#e8303a', angle: 9, scale: 2 },
  v2_carimbo_chorei: { tool: 'stamp', theme: 'neutro', text: 'Chorei', color: '#3c8cff', angle: -12, scale: 2 },
});

export default { VERSION, validateRecipe, render, renderTicket, renderPostcard, renderStamp, renderSpriteGrid, renderAvatar, renderInvitePoster, renderPrivacyCurtain,
  renderScene, pixelizeImage, rasterFromImage, toCanvas, toDataURL, toPNGBlob, toImageData, scaleUp, cleanText, rotateShear, PALETTES, THEMES, PRESETS, SPECS, Raster,
  AVATAR_PARTS, FRAME_STYLES, SKY_FX, STYLE_SCENES, SILHOUETTES, CELESTIALS, WEATHERS };

export { renderSceneV1, pixelizeImageV1, renderStampV1, renderTicketV1, renderPostcardV1, renderInvitePosterV1, renderPrivacyCurtainV1, renderSpriteGridV1, validateRecipeV1 };
