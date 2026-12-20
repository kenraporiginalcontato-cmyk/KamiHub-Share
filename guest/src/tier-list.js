// Tier List 16-bit Colaborativa Ao Vivo (Desktop + Web + Android APK).
// Sincronização P2P item-a-item com validação fechada, busca de capas online,
// drag-and-drop no Desktop, 1-toque no celular e exportação PNG 16-bit.

export const TIERS = Object.freeze([
  Object.freeze({ id: 'S', label: 'S', color: '#f5c84c' }),
  Object.freeze({ id: 'A', label: 'A', color: '#4ade80' }),
  Object.freeze({ id: 'B', label: 'B', color: '#68e1fd' }),
  Object.freeze({ id: 'C', label: 'C', color: '#fde047' }),
  Object.freeze({ id: 'D', label: 'D', color: '#fb923c' }),
  Object.freeze({ id: 'F', label: 'F', color: '#f87171' }),
  Object.freeze({ id: 'pool', label: 'Sem Nota', color: '#94a3b8' }),
]);

export const TIER_PRESETS = Object.freeze([
  Object.freeze({ id: 'preset:animes-top', short: 'Top Animes', label: 'Top Animes', category: 'anime', title: 'Top Animes' }),
  Object.freeze({ id: 'preset:animes-shonen', short: 'Shonen', label: 'Animes Shonen', category: 'anime', title: 'Animes Shonen' }),
  Object.freeze({ id: 'preset:coop', short: 'Co-op', label: 'Jogos Co-op', category: 'game', title: 'Jogos Co-op' }),
  Object.freeze({ id: 'preset:terror', short: 'Terror', label: 'Filmes de Terror', category: 'movie', title: 'Filmes de Terror' }),
  Object.freeze({ id: 'preset:ps2-classicos', short: 'PS2', label: 'Clássicos PS2', category: 'game', title: 'Clássicos PS2' }),
  Object.freeze({ id: 'preset:library', short: 'Biblioteca', label: 'Minha Biblioteca PSXVV', category: 'library', title: 'Minha Biblioteca PSXVV' }),
]);

export const MAX_TIER_ITEMS = 64;
export const MAX_ITEM_THUMB_CHARS = 12000;
export const MAX_SEARCH_THUMB_CHARS = 3200;

const TIER_IDS = new Set(TIERS.map((t) => t.id));
const VALID_CATEGORIES = new Set(['anime', 'game', 'movie', 'series', 'library', 'all']);
const UNSAFE_CHARS = /[\u0000-\u001f\u007f-\u009f<>\p{Cs}\u202a-\u202e\u2066-\u2069]/u;
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const ITEM_ID_RE = /^[a-zA-Z0-9_-]{1,24}$/;
const BASE64_BODY_RE = /^[A-Za-z0-9+/]+={0,2}$/;

const MONOGRAM_PALETTE = Object.freeze([
  '#3b82f6', '#8b5cf6', '#ec4899', '#ef4444',
  '#f59e0b', '#10b981', '#06b6d4', '#6366f1',
  '#e11d48', '#14b8a6', '#d97706', '#7c3aed',
]);

function isPlainObject(v) {
  return Boolean(v) && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype;
}

function exactKeys(obj, keys) {
  if (!isPlainObject(obj)) return false;
  const actual = Object.keys(obj);
  return actual.length === keys.length && keys.every((k) => Object.hasOwn(obj, k));
}

function validText(s, maxLen, minLen = 1) {
  if (typeof s !== 'string') return false;
  if (UNSAFE_CHARS.test(s)) return false;
  const trimmed = s.trim();
  if (minLen > 0 && trimmed.length < minLen) return false;
  if (s.length > 0 && trimmed !== s) return false;
  return [...s].length <= maxLen;
}

function validThumbUri(uri, maxChars) {
  if (typeof uri !== 'string') return false;
  if (uri === '') return true;
  if (uri.length > maxChars) return false;
  let prefixLen = 0;
  if (uri.startsWith('data:image/webp;base64,')) prefixLen = 23;
  else if (uri.startsWith('data:image/jpeg;base64,')) prefixLen = 23;
  else if (uri.startsWith('data:image/png;base64,')) prefixLen = 22;
  else return false;
  const b64 = uri.slice(prefixLen);
  if (!b64.length || b64.length % 4 !== 0) return false;
  return BASE64_BODY_RE.test(b64);
}

export function sanitizeTierText(raw, maxLen = 60) {
  const clean = String(raw ?? '')
    .replace(/[\u0000-\u001f\u007f-\u009f<>\p{Cs}\u202a-\u202e\u2066-\u2069]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
  return [...clean].slice(0, maxLen).join('');
}

export function pickCardColor(title) {
  const s = String(title || 'K');
  let hash = 2166136261;
  for (let i = 0; i < s.length; i++) {
    hash ^= s.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return MONOGRAM_PALETTE[hash % MONOGRAM_PALETTE.length];
}

export function buildMonogram(title) {
  const words = sanitizeTierText(title, 60).split(/\s+/).filter(Boolean);
  if (!words.length) return '??';
  if (words.length === 1) return [...words[0]].slice(0, 2).join('').toUpperCase();
  return (([...words[0]][0] || '') + ([...words[1]][0] || '')).toUpperCase();
}

export function validTierListPacket(p) {
  if (!isPlainObject(p) || typeof p.op !== 'string') return false;
  switch (p.op) {
    case 'hello':
      return exactKeys(p, ['op']);
    case 'clear':
      return exactKeys(p, ['op']);
    case 'title':
      return exactKeys(p, ['op', 'title']) && validText(p.title, 80, 1);
    case 'add-item': {
      if (!exactKeys(p, ['op', 'item'])) return false;
      const it = p.item;
      return (
        exactKeys(it, ['id', 'title', 'tier', 'thumb', 'color']) &&
        typeof it.id === 'string' && ITEM_ID_RE.test(it.id) &&
        validText(it.title, 60, 1) &&
        typeof it.tier === 'string' && TIER_IDS.has(it.tier) &&
        validThumbUri(it.thumb, MAX_ITEM_THUMB_CHARS) &&
        typeof it.color === 'string' && HEX_COLOR_RE.test(it.color)
      );
    }
    case 'move':
      return (
        exactKeys(p, ['op', 'itemId', 'tier', 'order']) &&
        typeof p.itemId === 'string' && ITEM_ID_RE.test(p.itemId) &&
        typeof p.tier === 'string' && TIER_IDS.has(p.tier) &&
        Number.isSafeInteger(p.order) && p.order >= 0 && p.order <= MAX_TIER_ITEMS
      );
    case 'remove':
      return (
        exactKeys(p, ['op', 'itemId']) &&
        typeof p.itemId === 'string' && ITEM_ID_RE.test(p.itemId)
      );
    case 'search-req':
      return (
        exactKeys(p, ['op', 'reqId', 'category', 'query']) &&
        typeof p.reqId === 'string' && ITEM_ID_RE.test(p.reqId) &&
        typeof p.category === 'string' && VALID_CATEGORIES.has(p.category) &&
        validText(p.query, 80, 0)
      );
    case 'search-res':
      return (
        exactKeys(p, ['op', 'reqId', 'items']) &&
        typeof p.reqId === 'string' && ITEM_ID_RE.test(p.reqId) &&
        Array.isArray(p.items) && p.items.length <= 6 &&
        p.items.every((it) => (
          exactKeys(it, ['title', 'thumb', 'color']) &&
          validText(it.title, 60, 1) &&
          validThumbUri(it.thumb, MAX_SEARCH_THUMB_CHARS) &&
          typeof it.color === 'string' && HEX_COLOR_RE.test(it.color)
        ))
      );
    default:
      return false;
  }
}

export function createTierState(title = 'Tier List da Sala') {
  return {
    title: sanitizeTierText(title, 80) || 'Tier List da Sala',
    items: [],
    lastEvent: '',
  };
}

function tierLabelOf(tierId) {
  return TIERS.find((t) => t.id === tierId)?.label || tierId;
}

function normalizeOrders(items) {
  const byTier = new Map();
  for (const t of TIERS) byTier.set(t.id, []);
  for (const it of items) {
    const bucket = byTier.get(it.tier) || byTier.get('pool');
    bucket.push(it);
  }
  const out = [];
  for (const t of TIERS) {
    const bucket = byTier.get(t.id);
    bucket.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    bucket.forEach((it, idx) => {
      out.push({ ...it, tier: t.id, order: idx });
    });
  }
  return out;
}

export function applyTierAction(state, packet, actorName = '') {
  const base = state && typeof state === 'object'
    ? {
        title: typeof state.title === 'string' ? state.title : 'Tier List da Sala',
        items: Array.isArray(state.items) ? state.items : [],
        lastEvent: typeof state.lastEvent === 'string' ? state.lastEvent : '',
      }
    : createTierState();

  if (!validTierListPacket(packet)) return base;
  const actor = sanitizeTierText(actorName, 24);

  switch (packet.op) {
    case 'title': {
      const nextTitle = packet.title;
      return {
        ...base,
        title: nextTitle,
        lastEvent: actor ? `Título alterado por ${actor}` : 'Título atualizado',
      };
    }
    case 'add-item': {
      const incoming = packet.item;
      const existingIdx = base.items.findIndex((it) => it.id === incoming.id);
      if (existingIdx === -1 && base.items.length >= MAX_TIER_ITEMS) {
        return base;
      }
      const nextItems = base.items.map((it) => ({ ...it }));
      if (existingIdx >= 0) {
        nextItems[existingIdx] = {
          ...nextItems[existingIdx],
          title: incoming.title,
          tier: incoming.tier,
          thumb: incoming.thumb || nextItems[existingIdx].thumb || '',
          color: incoming.color,
        };
      } else {
        const sameTierCount = nextItems.filter((it) => it.tier === incoming.tier).length;
        nextItems.push({
          id: incoming.id,
          title: incoming.title,
          tier: incoming.tier,
          thumb: incoming.thumb,
          color: incoming.color,
          order: sameTierCount,
        });
      }
      return {
        ...base,
        items: normalizeOrders(nextItems),
        lastEvent: actor
          ? `"${incoming.title}" adicionado por ${actor}`
          : `"${incoming.title}" adicionado`,
      };
    }
    case 'move': {
      const target = base.items.find((it) => it.id === packet.itemId);
      if (!target) return base;
      const others = base.items.filter((it) => it.id !== packet.itemId).map((it) => ({ ...it }));
      const destBucket = others
        .filter((it) => it.tier === packet.tier)
        .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
      const rest = others.filter((it) => it.tier !== packet.tier);
      const insertAt = Math.max(0, Math.min(packet.order, destBucket.length));
      const moved = { ...target, tier: packet.tier };
      destBucket.splice(insertAt, 0, moved);
      destBucket.forEach((it, idx) => {
        it.order = idx;
      });
      const label = tierLabelOf(packet.tier);
      return {
        ...base,
        items: normalizeOrders([...rest, ...destBucket]),
        lastEvent: actor
          ? `"${target.title}" → ${label} · movido por ${actor}`
          : `"${target.title}" → ${label}`,
      };
    }
    case 'remove': {
      const removed = base.items.find((it) => it.id === packet.itemId);
      if (!removed) return base;
      const remaining = base.items.filter((it) => it.id !== packet.itemId);
      return {
        ...base,
        items: normalizeOrders(remaining),
        lastEvent: actor
          ? `"${removed.title}" removido por ${actor}`
          : `"${removed.title}" removido`,
      };
    }
    case 'clear':
      return {
        ...base,
        items: [],
        lastEvent: actor ? `Quadro limpo por ${actor}` : 'Quadro limpo',
      };
    default:
      return base;
  }
}

// ---------------------------------------------------------------------------
// Helpers de rede, miniaturas e exportação PNG (executados apenas no browser)
// ---------------------------------------------------------------------------

function makeId(prefix = 'tl') {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  let hex = '';
  for (const b of bytes) hex += b.toString(16).padStart(2, '0');
  return prefix + hex;
}

function el(parent, tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  if (tag === 'button') node.type = 'button';
  if (parent) parent.append(node);
  return node;
}

function loadImageElement(src, crossOrigin = false) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (crossOrigin) img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    const timer = setTimeout(() => reject(new Error('timeout')), 5500);
    img.onload = () => {
      clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      clearTimeout(timer);
      reject(new Error('img-error'));
    };
    img.src = src;
  });
}

function encodeCanvasCover(source, w, h, maxChars, initialQuality = 0.68) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext('2d');
  if (!g) return '';
  const sw = source.naturalWidth || source.videoWidth || source.width || w;
  const sh = source.naturalHeight || source.videoHeight || source.height || h;
  if (!sw || !sh) return '';

  // Cover crop centralizado para preservar proporção 64x88 sem esticar.
  const srcRatio = sw / sh;
  const dstRatio = w / h;
  let sx = 0, sy = 0, cropW = sw, cropH = sh;
  if (srcRatio > dstRatio) {
    cropW = sh * dstRatio;
    sx = (sw - cropW) / 2;
  } else {
    cropH = sw / dstRatio;
    sy = (sh - cropH) / 2;
  }

  g.fillStyle = '#0c1329';
  g.fillRect(0, 0, w, h);
  g.drawImage(source, sx, sy, cropW, cropH, 0, 0, w, h);

  const tryEncode = (mime, q) => {
    try {
      const data = canvas.toDataURL(mime, q);
      if (!data.startsWith(`data:${mime};base64,`)) return '';
      return data;
    } catch {
      return '';
    }
  };

  for (const mime of ['image/webp', 'image/jpeg']) {
    for (const q of [initialQuality, 0.56, 0.44, 0.32]) {
      const data = tryEncode(mime, q);
      if (data && data.length <= maxChars && validThumbUri(data, maxChars)) {
        return data;
      }
    }
  }
  return '';
}

async function fetchDesktopThumbDataUrl(imageUrl, w = 64, h = 88, maxChars = 7600, q = 0.68, signal) {
  if (!imageUrl) return '';
  let blob = null;
  try {
    if (imageUrl.startsWith('/api/library/art/')) {
      const res = await fetch(imageUrl, { signal });
      if (!res.ok) return '';
      blob = await res.blob();
    } else if (imageUrl.startsWith('https://')) {
      const res = await fetch('/api/kami-ai/tier-thumb', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Kami-Local': '1' },
        body: JSON.stringify({ url: imageUrl }),
        signal,
      });
      if (!res.ok) return '';
      blob = await res.blob();
    } else {
      return '';
    }
  } catch {
    return '';
  }
  if (!blob || !blob.size) return '';
  const objUrl = URL.createObjectURL(blob);
  try {
    const img = await loadImageElement(objUrl, false);
    return encodeCanvasCover(img, w, h, maxChars, q);
  } catch {
    return '';
  } finally {
    URL.revokeObjectURL(objUrl);
  }
}

async function fetchDirectWebThumbDataUrl(imageUrl, w = 64, h = 88, maxChars = 7600) {
  if (!imageUrl || !imageUrl.startsWith('https://')) return '';
  try {
    const img = await loadImageElement(imageUrl, true);
    return encodeCanvasCover(img, w, h, maxChars, 0.66);
  } catch {
    return '';
  }
}

async function desktopCatalogSearch(category, query, limit, signal) {
  const res = await fetch('/api/kami-ai/tier-search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Kami-Local': '1' },
    body: JSON.stringify({ category, query, limit }),
    signal,
  });
  if (!res.ok) return [];
  const json = await res.json();
  return Array.isArray(json?.items) ? json.items : [];
}

async function webDirectFallbackSearch(category, query, signal) {
  const lower = String(query || '').trim().toLowerCase();
  const list = [];
  try {
    if (lower === 'preset:animes-top' || (category === 'anime' && !lower)) {
      const r = await fetch('https://api.jikan.moe/v4/top/anime?limit=10&sfw=true', { signal });
      if (r.ok) {
        const d = await r.json();
        for (const it of d.data || []) {
          list.push({
            title: sanitizeTierText(it.title || it.title_english, 60),
            image_url: it.images?.webp?.image_url || it.images?.jpg?.image_url || '',
            subtitle: it.type || 'Anime',
            source: 'Jikan',
          });
        }
      }
    } else if (lower === 'preset:animes-shonen') {
      const r = await fetch('https://api.jikan.moe/v4/anime?genres=27&order_by=members&sort=desc&limit=10&sfw=true', { signal });
      if (r.ok) {
        const d = await r.json();
        for (const it of d.data || []) {
          list.push({
            title: sanitizeTierText(it.title || it.title_english, 60),
            image_url: it.images?.webp?.image_url || it.images?.jpg?.image_url || '',
            subtitle: it.type || 'Shonen',
            source: 'Jikan',
          });
        }
      }
    } else if (category === 'series' && lower && !lower.startsWith('preset:')) {
      const r = await fetch('https://api.tvmaze.com/search/shows?q=' + encodeURIComponent(query), { signal });
      if (r.ok) {
        const d = await r.json();
        for (const entry of (d || []).slice(0, 10)) {
          const show = entry.show || {};
          const rawImg = show.image?.medium || show.image?.original || '';
          list.push({
            title: sanitizeTierText(show.name, 60),
            image_url: rawImg.replace(/^http:\/\//, 'https://'),
            subtitle: show.genres?.[0] || 'Série',
            source: 'TVMaze',
          });
        }
      }
    } else if ((category === 'anime' || category === 'all') && lower && !lower.startsWith('preset:')) {
      const r = await fetch('https://api.jikan.moe/v4/anime?q=' + encodeURIComponent(query) + '&limit=10&sfw=true', { signal });
      if (r.ok) {
        const d = await r.json();
        for (const it of d.data || []) {
          list.push({
            title: sanitizeTierText(it.title || it.title_english, 60),
            image_url: it.images?.webp?.image_url || it.images?.jpg?.image_url || '',
            subtitle: it.type || 'Anime',
            source: 'Jikan',
          });
        }
      }
    }
  } catch {
    return [];
  }
  return list.filter((it) => it.title);
}

async function renderTierListCanvas(state) {
  const rankTiers = TIERS.filter((t) => t.id !== 'pool');
  const cardW = 92;
  const cardH = 122;
  const gap = 10;
  const pad = 20;
  const rankW = 86;
  const cols = 8;
  const trayW = cols * cardW + (cols + 1) * gap;
  const totalW = pad * 2 + rankW + trayW;
  const headerH = 78;
  const footerH = 38;

  const grouped = rankTiers.map((tier) => ({
    tier,
    items: state.items
      .filter((it) => it.tier === tier.id)
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0)),
  }));

  const rowHeights = grouped.map(({ items }) => {
    const rows = Math.max(1, Math.ceil(items.length / cols));
    return Math.max(cardH + gap * 2, rows * (cardH + gap) + gap);
  });

  const totalH = headerH + rowHeights.reduce((a, b) => a + b + 8, 0) + footerH + pad;
  const canvas = document.createElement('canvas');
  canvas.width = totalW;
  canvas.height = totalH;
  const g = canvas.getContext('2d');
  if (!g) return canvas;

  // Fundo 16-bit listrado azul-noite
  g.fillStyle = '#0c1329';
  g.fillRect(0, 0, totalW, totalH);
  g.fillStyle = '#101a36';
  for (let x = 0; x < totalW; x += 36) {
    g.fillRect(x, 0, 18, totalH);
  }

  // Moldura externa
  g.strokeStyle = '#060a18';
  g.lineWidth = 6;
  g.strokeRect(3, 3, totalW - 6, totalH - 6);
  g.strokeStyle = '#34447d';
  g.lineWidth = 2;
  g.strokeRect(8, 8, totalW - 16, totalH - 16);

  // Cabeçalho
  g.fillStyle = '#18203c';
  g.fillRect(pad, 16, totalW - pad * 2, 50);
  g.strokeStyle = '#060a18';
  g.lineWidth = 3;
  g.strokeRect(pad, 16, totalW - pad * 2, 50);

  g.fillStyle = '#f5c84c';
  g.font = 'bold 20px "Press Start 2P", Consolas, monospace';
  g.textBaseline = 'middle';
  const titleStr = sanitizeTierText(state.title || 'Tier List da Sala', 42);
  g.fillText(titleStr, pad + 16, 42);

  g.fillStyle = '#68e1fd';
  g.font = 'bold 14px Consolas, monospace';
  g.textAlign = 'right';
  g.fillText('KamiHub · Tier List Ao Vivo', totalW - pad - 16, 42);
  g.textAlign = 'left';

  // Pré-carrega todas as miniaturas em paralelo
  const imgMap = new Map();
  await Promise.all(
    state.items.map(async (it) => {
      if (!it.thumb) return;
      try {
        const img = await loadImageElement(it.thumb, false);
        imgMap.set(it.id, img);
      } catch {
        // fallback para monograma
      }
    }),
  );

  // Desenha cada faixa S..F
  let y = headerH;
  for (let r = 0; r < grouped.length; r++) {
    const { tier, items } = grouped[r];
    const rowH = rowHeights[r];

    // Sombra sólida 16-bit da linha
    g.fillStyle = '#060a18';
    g.fillRect(pad + 4, y + 4, totalW - pad * 2, rowH);

    // Fundo da bandeja
    g.fillStyle = '#141d3a';
    g.fillRect(pad, y, totalW - pad * 2, rowH);

    // Coluna do Rank
    g.fillStyle = tier.color;
    g.fillRect(pad, y, rankW, rowH);
    g.fillStyle = 'rgba(255,255,255,0.22)';
    g.fillRect(pad, y, rankW, 4);
    g.fillStyle = 'rgba(0,0,0,0.2)';
    g.fillRect(pad, y + rowH - 4, rankW, 4);

    // Letra do Rank
    g.fillStyle = '#080b14';
    g.font = 'bold 34px "Press Start 2P", Consolas, monospace';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(tier.label, pad + rankW / 2, y + rowH / 2 + 2);
    g.textAlign = 'left';

    // Cards da faixa
    items.forEach((it, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const cx = pad + rankW + gap + col * (cardW + gap);
      const cy = y + gap + row * (cardH + gap);

      // Sombra do card
      g.fillStyle = '#060a18';
      g.fillRect(cx + 3, cy + 3, cardW, cardH);

      // Fundo / capa
      const coverH = cardH - 28;
      const img = imgMap.get(it.id);
      if (img) {
        g.drawImage(img, cx, cy, cardW, coverH);
      } else {
        g.fillStyle = it.color || pickCardColor(it.title);
        g.fillRect(cx, cy, cardW, coverH);
        g.fillStyle = 'rgba(8,11,20,0.22)';
        for (let py = 0; py < coverH; py += 8) {
          g.fillRect(cx, cy + py, cardW, 4);
        }
        g.fillStyle = '#f7f9ff';
        g.font = 'bold 26px Consolas, monospace';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(buildMonogram(it.title), cx + cardW / 2, cy + coverH / 2);
        g.textAlign = 'left';
      }

      // Faixa do título do card
      g.fillStyle = '#0d1429';
      g.fillRect(cx, cy + coverH, cardW, 28);
      g.fillStyle = '#f7f9ff';
      g.font = 'bold 11px Consolas, monospace';
      g.textBaseline = 'middle';
      const shortTitle = [...it.title].length > 13 ? [...it.title].slice(0, 12).join('') + '…' : it.title;
      g.fillText(shortTitle, cx + 5, cy + coverH + 14);

      // Contorno do card
      g.strokeStyle = '#060a18';
      g.lineWidth = 2;
      g.strokeRect(cx, cy, cardW, cardH);
    });

    // Contorno da linha + divisória do rank
    g.strokeStyle = '#060a18';
    g.lineWidth = 3;
    g.strokeRect(pad, y, totalW - pad * 2, rowH);
    g.beginPath();
    g.moveTo(pad + rankW, y);
    g.lineTo(pad + rankW, y + rowH);
    g.stroke();

    y += rowH + 8;
  }

  // Rodapé
  g.fillStyle = '#94a3b8';
  g.font = '13px Consolas, monospace';
  g.textBaseline = 'middle';
  const rankedCount = state.items.filter((it) => it.tier !== 'pool').length;
  g.fillText(`${rankedCount} item(ns) ranqueado(s) · Feito no KamiHub v1.5`, pad, totalH - 20);

  return canvas;
}

// ---------------------------------------------------------------------------
// Montagem do módulo na sala social
// ---------------------------------------------------------------------------

export function mountTierList(ctx) {
  const signal = ctx.signal;
  let state = createTierState('Tier List da Sala');
  let activeCardId = null;
  let dragCardId = null;
  let searchResults = [];
  let searchAbort = null;
  let titleDebounce = null;
  let syncTimers = [];
  let lastHostSearchAt = new Map();
  const pendingSearchReqs = new Map();

  const localName = () => sanitizeTierText(ctx.getClient?.()?.displayName || 'Você', 24) || 'Você';
  const peerName = (peer) => {
    const found = ctx.getParticipants?.().find((p) => p.id === peer?.id);
    return sanitizeTierText(found?.name || peer?.name || 'Amigo', 24) || 'Amigo';
  };
  const ownerPeerId = () => {
    const client = ctx.getClient?.();
    if (!client) return null;
    if (client.roomOwnerPeerId && client.roomOwnerPeerId !== client.localPeerId) {
      return client.roomOwnerPeerId;
    }
    for (const p of client.peers?.values?.() || []) {
      if (!p.closed && !p.interrupted && p.controlDc?.readyState === 'open') return p.id;
    }
    return null;
  };

  // Botão na toolbar de atividades da sala
  const openBtn = el(ctx.toolbar, 'button', 'tl-toolbar-btn', '📊 Tier List Ao Vivo');
  openBtn.id = 'tier-list-open';
  openBtn.title = 'Abrir Tier List 16-bit colaborativa ao vivo';

  // Dialog principal
  const dialog = el(document.body, 'dialog', 'tl-dialog');
  dialog.id = 'tier-list-dialog';
  dialog.setAttribute('aria-labelledby', 'tl-heading-label');

  // Cabeçalho
  const header = el(dialog, 'header', 'tl-header');
  const titleWrap = el(header, 'div', 'tl-title-wrap');
  const headingBadge = el(titleWrap, 'span', 'tl-badge', 'TIER LIST');
  headingBadge.id = 'tl-heading-label';
  const titleInput = el(titleWrap, 'input', 'tl-title-input');
  titleInput.type = 'text';
  titleInput.maxLength = 80;
  titleInput.value = state.title;
  titleInput.setAttribute('aria-label', 'Título da Tier List');

  const headActions = el(header, 'div', 'tl-head-actions');
  const toggleSearchBtn = el(headActions, 'button', 'tl-btn tl-btn-secondary', '🔍 Capas');
  toggleSearchBtn.setAttribute('aria-expanded', 'true');
  const pngBtn = el(headActions, 'button', 'tl-btn tl-btn-gold', '📸 Salvar PNG');
  const clearBtn = el(headActions, 'button', 'tl-btn tl-btn-danger', 'Limpar');
  const closeBtn = el(headActions, 'button', 'tl-btn tl-btn-close', '×');
  closeBtn.setAttribute('aria-label', 'Fechar Tier List');

  // Área de busca online + modelos prontos + card manual
  const searchPanel = el(dialog, 'section', 'tl-search-panel');

  const searchForm = el(searchPanel, 'form', 'tl-search-row');
  const categorySelect = el(searchForm, 'select', 'tl-select');
  categorySelect.setAttribute('aria-label', 'Categoria de busca');
  for (const [val, label] of [
    ['anime', 'Animes'],
    ['game', 'Jogos'],
    ['movie', 'Filmes'],
    ['series', 'Séries'],
    ['library', 'Biblioteca PSXVV'],
    ['all', 'Todos'],
  ]) {
    const opt = el(categorySelect, 'option', '', label);
    opt.value = val;
  }

  const queryInput = el(searchForm, 'input', 'tl-input');
  queryInput.type = 'search';
  queryInput.maxLength = 80;
  queryInput.placeholder = 'Buscar anime, jogo ou filme...';
  queryInput.setAttribute('aria-label', 'Buscar anime, jogo ou filme');

  const searchBtn = el(searchForm, 'button', 'tl-btn tl-btn-cyan', 'Buscar');
  searchBtn.type = 'submit';

  // Chips de modelos 1-clique
  const presetRow = el(searchPanel, 'div', 'tl-presets');
  for (const preset of TIER_PRESETS) {
    const chip = el(presetRow, 'button', 'tl-chip', preset.short);
    chip.title = preset.label;
    chip.dataset.preset = preset.id;
    chip.onclick = () => runCatalogSearch(preset.category, preset.id, preset.title);
  }

  // Faixa de resultados clicáveis
  const resultsWrap = el(searchPanel, 'div', 'tl-results-wrap');
  resultsWrap.hidden = true;
  const resultsHead = el(resultsWrap, 'div', 'tl-results-head');
  const resultsInfo = el(resultsHead, 'span', 'tl-results-info', '');
  const addAllBtn = el(resultsHead, 'button', 'tl-btn tl-btn-sm tl-btn-gold', '+ Adicionar Todos');
  const resultsStrip = el(resultsWrap, 'div', 'tl-results-strip');

  // Card manual + upload local de imagem
  const manualForm = el(searchPanel, 'form', 'tl-manual-row');
  const manualInput = el(manualForm, 'input', 'tl-input tl-manual-input');
  manualInput.type = 'text';
  manualInput.maxLength = 60;
  manualInput.placeholder = 'Ou criar card manual (título + foto opcional)...';
  manualInput.setAttribute('aria-label', 'Título do card manual');

  const fileInput = el(manualForm, 'input');
  fileInput.type = 'file';
  fileInput.accept = 'image/png,image/jpeg,image/webp';
  fileInput.hidden = true;
  let pendingManualThumb = '';

  const photoBtn = el(manualForm, 'button', 'tl-btn tl-btn-secondary', '📷 Foto');
  photoBtn.onclick = () => fileInput.click();
  const addManualBtn = el(manualForm, 'button', 'tl-btn tl-btn-gold', '+ Card');
  addManualBtn.type = 'submit';

  // Quadro principal (S / A / B / C / D / F / Sem Nota)
  const board = el(dialog, 'div', 'tl-board');

  // Rodapé de status
  const footer = el(dialog, 'footer', 'tl-footer');
  const statusEl = el(footer, 'div', 'tl-status', 'Arraste ou toque num card para dar nota.');
  statusEl.setAttribute('role', 'status');
  const countEl = el(footer, 'span', 'tl-count', '0 / 64 cards');

  function setStatus(text) {
    statusEl.textContent = text;
  }

  function broadcast(packet, targetPeerId) {
    if (!validTierListPacket(packet)) return false;
    return ctx.send(packet, targetPeerId);
  }

  function applyLocal(packet) {
    state = applyTierAction(state, packet, localName());
    broadcast(packet);
    renderBoard();
  }

  function updateTitleInput() {
    if (document.activeElement !== titleInput && titleInput.value !== state.title) {
      titleInput.value = state.title;
    }
  }

  function closePicker() {
    activeCardId = null;
    for (const p of board.querySelectorAll('.tl-picker')) p.remove();
    for (const c of board.querySelectorAll('.tl-card.is-selected')) c.classList.remove('is-selected');
  }

  function createPickerForCard(cardEl, item) {
    closePicker();
    activeCardId = item.id;
    cardEl.classList.add('is-selected');

    const picker = el(cardEl, 'div', 'tl-picker');
    picker.setAttribute('role', 'toolbar');
    picker.setAttribute('aria-label', `Mover ${item.title}`);
    picker.addEventListener('click', (e) => e.stopPropagation());

    for (const tier of TIERS) {
      const btn = el(picker, 'button', 'tl-pick-btn', tier.id === 'pool' ? '?' : tier.label);
      btn.title = tier.id === 'pool' ? 'Mover para Sem Nota' : `Mover para Tier ${tier.label}`;
      btn.style.setProperty('--tier-color', tier.color);
      if (item.tier === tier.id) btn.classList.add('is-current');
      btn.onclick = () => {
        const destCount = state.items.filter((x) => x.tier === tier.id && x.id !== item.id).length;
        closePicker();
        applyLocal({ op: 'move', itemId: item.id, tier: tier.id, order: destCount });
      };
    }

    const sameTier = state.items
      .filter((x) => x.tier === item.tier)
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    const idx = sameTier.findIndex((x) => x.id === item.id);

    if (idx > 0) {
      const leftBtn = el(picker, 'button', 'tl-pick-btn tl-pick-util', '◀');
      leftBtn.title = 'Mover para esquerda';
      leftBtn.onclick = () => {
        closePicker();
        applyLocal({ op: 'move', itemId: item.id, tier: item.tier, order: idx - 1 });
      };
    }
    if (idx >= 0 && idx < sameTier.length - 1) {
      const rightBtn = el(picker, 'button', 'tl-pick-btn tl-pick-util', '▶');
      rightBtn.title = 'Mover para direita';
      rightBtn.onclick = () => {
        closePicker();
        applyLocal({ op: 'move', itemId: item.id, tier: item.tier, order: idx + 1 });
      };
    }

    const delBtn = el(picker, 'button', 'tl-pick-btn tl-pick-del', '×');
    delBtn.title = 'Remover card';
    delBtn.onclick = () => {
      closePicker();
      applyLocal({ op: 'remove', itemId: item.id });
    };
  }

  function renderBoard() {
    updateTitleInput();
    countEl.textContent = `${state.items.length} / ${MAX_TIER_ITEMS} cards`;
    if (state.lastEvent) setStatus(state.lastEvent);

    const prevSelected = activeCardId;
    board.replaceChildren();

    for (const tier of TIERS) {
      const row = el(board, 'div', 'tl-row');
      if (tier.id === 'pool') row.classList.add('tl-row-pool');
      row.dataset.tier = tier.id;

      const rank = el(row, 'div', 'tl-rank', tier.label);
      rank.style.setProperty('--tier-color', tier.color);

      const tray = el(row, 'div', 'tl-tray');
      tray.dataset.tier = tier.id;

      tray.addEventListener('dragover', (e) => {
        if (!dragCardId) return;
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
        row.classList.add('is-drag-over');
      });
      tray.addEventListener('dragleave', (e) => {
        if (!row.contains(e.relatedTarget)) row.classList.remove('is-drag-over');
      });
      tray.addEventListener('drop', (e) => {
        e.preventDefault();
        row.classList.remove('is-drag-over');
        const id = dragCardId || e.dataTransfer?.getData('text/plain');
        dragCardId = null;
        if (!id || !ITEM_ID_RE.test(id)) return;
        const destCount = state.items.filter((x) => x.tier === tier.id && x.id !== id).length;
        closePicker();
        applyLocal({ op: 'move', itemId: id, tier: tier.id, order: destCount });
      });

      const items = state.items
        .filter((it) => it.tier === tier.id)
        .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

      if (!items.length && tier.id === 'pool') {
        el(tray, 'span', 'tl-empty-hint', 'Busque capas acima ou clique num modelo pronto para começar!');
      }

      items.forEach((item, idx) => {
        const card = el(tray, 'div', 'tl-card');
        card.draggable = true;
        card.tabIndex = 0;
        card.dataset.itemId = item.id;
        card.setAttribute('role', 'button');
        card.setAttribute('aria-label', `${item.title} (${tier.label}) — toque para mover`);

        const media = el(card, 'div', 'tl-card-media');
        if (item.thumb) {
          const img = el(media, 'img', 'tl-card-img');
          img.src = item.thumb;
          img.alt = item.title;
          img.draggable = false;
        } else {
          const mono = el(media, 'div', 'tl-monogram', buildMonogram(item.title));
          mono.style.backgroundColor = item.color || pickCardColor(item.title);
        }

        el(card, 'div', 'tl-card-title', item.title);

        card.addEventListener('dragstart', (e) => {
          dragCardId = item.id;
          closePicker();
          card.classList.add('is-dragging');
          if (e.dataTransfer) {
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', item.id);
          }
        });
        card.addEventListener('dragend', () => {
          dragCardId = null;
          card.classList.remove('is-dragging');
          for (const r of board.querySelectorAll('.tl-row.is-drag-over')) r.classList.remove('is-drag-over');
        });
        card.addEventListener('dragover', (e) => {
          if (!dragCardId || dragCardId === item.id) return;
          e.preventDefault();
          e.stopPropagation();
          row.classList.add('is-drag-over');
        });
        card.addEventListener('drop', (e) => {
          e.preventDefault();
          e.stopPropagation();
          row.classList.remove('is-drag-over');
          const id = dragCardId || e.dataTransfer?.getData('text/plain');
          dragCardId = null;
          if (!id || id === item.id || !ITEM_ID_RE.test(id)) return;
          closePicker();
          applyLocal({ op: 'move', itemId: id, tier: tier.id, order: idx });
        });

        card.addEventListener('click', (e) => {
          e.stopPropagation();
          if (activeCardId === item.id) closePicker();
          else createPickerForCard(card, item);
        });
        card.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            if (activeCardId === item.id) closePicker();
            else createPickerForCard(card, item);
          }
        });

        if (prevSelected === item.id) {
          createPickerForCard(card, item);
        }
      });
    }
  }

  function addCardToBoard(title, thumb, color) {
    const cleanTitle = sanitizeTierText(title, 60);
    if (!cleanTitle) return false;
    if (state.items.length >= MAX_TIER_ITEMS) {
      setStatus(`Limite de ${MAX_TIER_ITEMS} cards atingido.`);
      return false;
    }
    const cleanThumb = validThumbUri(thumb || '', MAX_ITEM_THUMB_CHARS) ? (thumb || '') : '';
    const cleanColor = HEX_COLOR_RE.test(color || '') ? color : pickCardColor(cleanTitle);
    const packet = {
      op: 'add-item',
      item: {
        id: makeId('tl'),
        title: cleanTitle,
        tier: 'pool',
        thumb: cleanThumb,
        color: cleanColor,
      },
    };
    applyLocal(packet);
    return true;
  }

  function renderSearchResults() {
    resultsStrip.replaceChildren();
    if (!searchResults.length) {
      resultsWrap.hidden = true;
      return;
    }
    resultsWrap.hidden = false;
    resultsInfo.textContent = `${searchResults.length} resultado(s) — clique para adicionar`;

    const existingTitles = new Set(state.items.map((it) => it.title.toLowerCase()));

    searchResults.forEach((entry) => {
      const btn = el(resultsStrip, 'button', 'tl-res-card');
      const already = existingTitles.has(entry.title.toLowerCase());
      if (already) btn.classList.add('is-added');
      btn.title = `${entry.title}${entry.subtitle ? ' · ' + entry.subtitle : ''}`;

      const media = el(btn, 'div', 'tl-res-media');
      if (entry.thumb) {
        const img = el(media, 'img', 'tl-res-img');
        img.src = entry.thumb;
        img.alt = entry.title;
      } else {
        const mono = el(media, 'div', 'tl-monogram', buildMonogram(entry.title));
        mono.style.backgroundColor = entry.color || pickCardColor(entry.title);
      }

      if (entry.source) {
        el(media, 'span', 'tl-res-source', entry.source);
      }
      el(btn, 'span', 'tl-res-title', entry.title);

      btn.onclick = () => {
        if (addCardToBoard(entry.title, entry.thumb, entry.color)) {
          btn.classList.add('is-added');
        }
      };
    });
  }

  addAllBtn.onclick = () => {
    if (!searchResults.length) return;
    const existing = new Set(state.items.map((it) => it.title.toLowerCase()));
    let added = 0;
    searchResults.forEach((entry, idx) => {
      if (existing.has(entry.title.toLowerCase())) return;
      if (state.items.length + added >= MAX_TIER_ITEMS) return;
      existing.add(entry.title.toLowerCase());
      added++;
      const t = setTimeout(() => {
        if (signal?.aborted) return;
        addCardToBoard(entry.title, entry.thumb, entry.color);
        renderSearchResults();
      }, idx * 55);
      syncTimers.push(t);
    });
    if (!added) setStatus('Todos os cards da lista já estão no quadro.');
  };

  async function requestHostP2pSearch(category, query) {
    const target = ownerPeerId();
    if (!target) return null;
    const reqId = makeId('sr');
    const packet = { op: 'search-req', reqId, category, query };
    if (!broadcast(packet, target)) return null;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        pendingSearchReqs.delete(reqId);
        resolve(null);
      }, 6000);
      pendingSearchReqs.set(reqId, (items) => {
        clearTimeout(timer);
        pendingSearchReqs.delete(reqId);
        resolve(items);
      });
    });
  }

  async function runCatalogSearch(category, rawQuery, suggestedTitle = '') {
    searchAbort?.abort();
    searchAbort = new AbortController();
    const mySignal = searchAbort.signal;

    const cleanCat = VALID_CATEGORIES.has(category) ? category : 'all';
    const cleanQuery = sanitizeTierText(rawQuery, 80);

    if (suggestedTitle && state.items.length === 0) {
      applyLocal({ op: 'title', title: sanitizeTierText(suggestedTitle, 80) });
    }

    searchBtn.disabled = true;
    setStatus('Buscando capas 16-bit...');
    resultsWrap.hidden = false;
    resultsInfo.textContent = 'Carregando catálogo...';
    resultsStrip.replaceChildren();

    try {
      if (ctx.desktop) {
        const rawItems = await desktopCatalogSearch(cleanCat, cleanQuery, 12, mySignal);
        if (mySignal.aborted) return;
        const enriched = await Promise.all(
          rawItems.map(async (it) => {
            const title = sanitizeTierText(it.title, 60);
            const thumb = await fetchDesktopThumbDataUrl(it.image_url, 64, 88, 7600, 0.68, mySignal);
            return {
              title,
              thumb,
              color: pickCardColor(title),
              subtitle: sanitizeTierText(it.subtitle || '', 48),
              source: sanitizeTierText(it.source || '', 16),
            };
          }),
        );
        if (mySignal.aborted) return;
        searchResults = enriched.filter((it) => it.title);
      } else {
        // No Mobile/Android APK, pede ao Anfitrião Desktop via P2P (zero violação de CSP!).
        const fromHost = await requestHostP2pSearch(cleanCat, cleanQuery);
        if (mySignal.aborted) return;
        if (Array.isArray(fromHost)) {
          searchResults = fromHost.map((it) => ({
            title: it.title,
            thumb: it.thumb,
            color: it.color,
            subtitle: '',
            source: 'Host',
          }));
        } else {
          // Fallback para navegador web avulso sem anfitrião Desktop conectado.
          const direct = await webDirectFallbackSearch(cleanCat, cleanQuery, mySignal);
          if (mySignal.aborted) return;
          const enriched = await Promise.all(
            direct.map(async (it) => ({
              title: it.title,
              thumb: await fetchDirectWebThumbDataUrl(it.image_url, 64, 88, 7600),
              color: pickCardColor(it.title),
              subtitle: it.subtitle,
              source: it.source,
            })),
          );
          if (mySignal.aborted) return;
          searchResults = enriched.filter((it) => it.title);
        }
      }

      renderSearchResults();
      if (!searchResults.length) {
        if (!ctx.desktop && !ownerPeerId()) {
          setStatus('Sem resultados locais. Entre na sala de um PC anfitrião ou crie um card manual.');
        } else if (cleanCat === 'library' || cleanQuery === 'preset:library') {
          setStatus('Nenhum jogo na biblioteca PSXVV ainda. Adicione ROMs na aba Biblioteca!');
        } else {
          setStatus('Nenhuma capa encontrada. Tente outro termo ou adicione um card manual.');
        }
      } else {
        setStatus(`${searchResults.length} capa(s) pronta(s)! Clique para mandar ao quadro.`);
      }
    } catch {
      if (!mySignal.aborted) {
        resultsWrap.hidden = true;
        setStatus('Não foi possível consultar o catálogo agora. Use o card manual abaixo!');
      }
    } finally {
      if (!mySignal.aborted) searchBtn.disabled = false;
    }
  }

  async function answerHostSearchReq(peer, req) {
    if (!ctx.desktop || !peer?.id) return;
    const now = performance.now();
    const prev = lastHostSearchAt.get(peer.id) || 0;
    if (now - prev < 1400) return;
    lastHostSearchAt.set(peer.id, now);

    try {
      const rawItems = await desktopCatalogSearch(req.category, req.query, 6, signal);
      const compact = await Promise.all(
        rawItems.slice(0, 6).map(async (it) => {
          const title = sanitizeTierText(it.title, 60);
          const thumb = await fetchDesktopThumbDataUrl(it.image_url, 48, 66, 3000, 0.54, signal);
          return {
            title,
            thumb: validThumbUri(thumb, MAX_SEARCH_THUMB_CHARS) ? thumb : '',
            color: pickCardColor(title),
          };
        }),
      );
      const items = compact.filter((it) => it.title).slice(0, 6);
      broadcast({ op: 'search-res', reqId: req.reqId, items }, peer.id);
    } catch {
      broadcast({ op: 'search-res', reqId: req.reqId, items: [] }, peer.id);
    }
  }

  function syncToPeer(peerId) {
    if (!peerId) return;
    if (state.title && state.title !== 'Tier List da Sala') {
      broadcast({ op: 'title', title: state.title }, peerId);
    }
    state.items.forEach((it, idx) => {
      const t = setTimeout(() => {
        if (signal?.aborted) return;
        broadcast(
          {
            op: 'add-item',
            item: {
              id: it.id,
              title: it.title,
              tier: it.tier,
              thumb: it.thumb,
              color: it.color,
            },
          },
          peerId,
        );
      }, (idx + 1) * 65);
      syncTimers.push(t);
    });
  }

  // Eventos da UI
  searchForm.addEventListener('submit', (e) => {
    e.preventDefault();
    runCatalogSearch(categorySelect.value, queryInput.value);
  });

  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    fileInput.value = '';
    if (!file) return;
    const objUrl = URL.createObjectURL(file);
    try {
      const img = await loadImageElement(objUrl, false);
      pendingManualThumb = encodeCanvasCover(img, 64, 88, 7600, 0.68);
      if (pendingManualThumb) {
        photoBtn.textContent = '📷 Foto OK';
        photoBtn.classList.add('is-ready');
        if (!manualInput.value.trim()) {
          manualInput.value = sanitizeTierText(file.name.replace(/\.[^.]+$/, ''), 60);
        }
      }
    } catch {
      setStatus('Não consegui ler essa imagem.');
    } finally {
      URL.revokeObjectURL(objUrl);
    }
  });

  manualForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const title = sanitizeTierText(manualInput.value, 60);
    if (!title) return;
    if (addCardToBoard(title, pendingManualThumb, pickCardColor(title))) {
      manualInput.value = '';
      pendingManualThumb = '';
      photoBtn.textContent = '📷 Foto';
      photoBtn.classList.remove('is-ready');
    }
  });

  const commitTitle = () => {
    clearTimeout(titleDebounce);
    const clean = sanitizeTierText(titleInput.value, 80);
    if (!clean || clean === state.title) return;
    applyLocal({ op: 'title', title: clean });
  };
  titleInput.addEventListener('input', () => {
    clearTimeout(titleDebounce);
    titleDebounce = setTimeout(commitTitle, 500);
  });
  titleInput.addEventListener('blur', commitTitle);
  titleInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      titleInput.blur();
    }
  });

  toggleSearchBtn.onclick = () => {
    searchPanel.hidden = !searchPanel.hidden;
    toggleSearchBtn.setAttribute('aria-expanded', String(!searchPanel.hidden));
  };

  clearBtn.onclick = () => {
    if (!state.items.length) return;
    closePicker();
    applyLocal({ op: 'clear' });
  };

  pngBtn.onclick = async () => {
    pngBtn.disabled = true;
    setStatus('Renderizando Tier List 16-bit em PNG...');
    try {
      const canvas = await renderTierListCanvas(state);
      const slug = (state.title || 'tier-list')
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-zA-Z0-9_-]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 48) || 'tier-list';
      const filename = `KamiHub-${slug}.png`;
      if (typeof ctx.downloadPng === 'function') {
        ctx.downloadPng(canvas, filename);
        setStatus('PNG salvo!');
      } else {
        await new Promise((resolve, reject) => {
          canvas.toBlob((blob) => {
            if (!blob) return reject(new Error('blob-empty'));
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = filename;
            a.click();
            setTimeout(() => URL.revokeObjectURL(url), 25000);
            resolve();
          }, 'image/png');
        });
        setStatus('PNG baixado com sucesso!');
      }
    } catch {
      setStatus('Falha ao gerar o PNG da Tier List.');
    } finally {
      pngBtn.disabled = false;
    }
  };

  closeBtn.onclick = () => dialog.close();
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog || e.target === board) closePicker();
  });
  dialog.addEventListener('keydown', (e) => e.stopPropagation());

  function open() {
    if (signal?.aborted) return;
    if (ctx.isInputCaptured?.()) {
      ctx.notify?.('Solte o controle remoto para abrir a Tier List.');
      return;
    }
    ctx.closeToolbar?.();
    renderBoard();
    if (!dialog.open) dialog.showModal();
    broadcast({ op: 'hello' });
  }

  openBtn.onclick = open;

  function receive(peer, payload) {
    if (signal?.aborted || !validTierListPacket(payload)) return false;
    if (payload.op === 'hello') {
      if (state.items.length > 0 || state.title !== 'Tier List da Sala') {
        syncToPeer(peer?.id);
      }
      return true;
    }
    if (payload.op === 'search-req') {
      answerHostSearchReq(peer, payload);
      return true;
    }
    if (payload.op === 'search-res') {
      const waiter = pendingSearchReqs.get(payload.reqId);
      if (waiter) waiter(payload.items);
      return true;
    }

    const who = peerName(peer);
    state = applyTierAction(state, payload, who);
    if (dialog.open) {
      renderBoard();
      renderSearchResults();
    } else if (payload.op === 'add-item' || payload.op === 'move') {
      openBtn.classList.add('tl-unread');
    }
    return true;
  }

  function sync(peerId) {
    if (signal?.aborted) return;
    if (state.items.length > 0 || state.title !== 'Tier List da Sala') {
      syncToPeer(peerId);
    }
  }

  function refresh() {
    if (signal?.aborted) return;
    if (dialog.open) {
      openBtn.classList.remove('tl-unread');
      renderBoard();
    }
  }

  function destroy() {
    searchAbort?.abort();
    clearTimeout(titleDebounce);
    for (const t of syncTimers) clearTimeout(t);
    syncTimers = [];
    for (const resolve of pendingSearchReqs.values()) resolve(null);
    pendingSearchReqs.clear();
    lastHostSearchAt.clear();
    if (dialog.open) dialog.close();
    dialog.remove();
    openBtn.remove();
  }

  signal?.addEventListener('abort', destroy, { once: true });

  return { open, sync, receive, refresh, destroy };
}
