import { readSprite, spriteId, spriteCanvas } from './kami-sprite.js?v=144';

export const DEFAULT_AVATAR_ID = 'pinguim-gorro';
export const AVATAR_CATEGORIES = ['fofos', 'pessoas', 'natal', 'terror'];
export const AVATAR_CATALOG = [
  // Fofos (16 novos)
  { id: 'fofo-gato-laranja', label: 'Gato Laranja', category: 'fofos', kind: 'png', src: './assets/avatares/fofos/fofo-gato-laranja.png' },
  { id: 'fofo-gato-preto', label: 'Gato Preto', category: 'fofos', kind: 'png', src: './assets/avatares/fofos/fofo-gato-preto.png' },
  { id: 'fofo-gato-rosa', label: 'Gato Rosa', category: 'fofos', kind: 'png', src: './assets/avatares/fofos/fofo-gato-rosa.png' },
  { id: 'fofo-cachorro-marrom', label: 'Cachorro Marrom', category: 'fofos', kind: 'png', src: './assets/avatares/fofos/fofo-cachorro-marrom.png' },
  { id: 'fofo-cachorro-dourado', label: 'Cachorro Dourado', category: 'fofos', kind: 'png', src: './assets/avatares/fofos/fofo-cachorro-dourado.png' },
  { id: 'fofo-coelho-branco', label: 'Coelho Branco', category: 'fofos', kind: 'png', src: './assets/avatares/fofos/fofo-coelho-branco.png' },
  { id: 'fofo-coelho-rosa', label: 'Coelho Rosa', category: 'fofos', kind: 'png', src: './assets/avatares/fofos/fofo-coelho-rosa.png' },
  { id: 'fofo-urso-marrom', label: 'Urso Marrom', category: 'fofos', kind: 'png', src: './assets/avatares/fofos/fofo-urso-marrom.png' },
  { id: 'fofo-panda', label: 'Panda', category: 'fofos', kind: 'png', src: './assets/avatares/fofos/fofo-panda.png' },
  { id: 'fofo-sapo-verde', label: 'Sapo Verde', category: 'fofos', kind: 'png', src: './assets/avatares/fofos/fofo-sapo-verde.png' },
  { id: 'fofo-raposa-laranja', label: 'Raposa', category: 'fofos', kind: 'png', src: './assets/avatares/fofos/fofo-raposa-laranja.png' },
  { id: 'fofo-coruja-lilas', label: 'Coruja Lilás', category: 'fofos', kind: 'png', src: './assets/avatares/fofos/fofo-coruja-lilas.png' },
  { id: 'fofo-pintinho-dourado', label: 'Pintinho', category: 'fofos', kind: 'png', src: './assets/avatares/fofos/fofo-pintinho-dourado.png' },
  { id: 'fofo-slime-menta', label: 'Slime Menta', category: 'fofos', kind: 'png', src: './assets/avatares/fofos/fofo-slime-menta.png' },
  { id: 'fofo-axolote-rosa', label: 'Axolote', category: 'fofos', kind: 'png', src: './assets/avatares/fofos/fofo-axolote-rosa.png' },
  { id: 'fofo-robo-azul', label: 'Robô Azul', category: 'fofos', kind: 'png', src: './assets/avatares/fofos/fofo-robo-azul.png' },

  // Pessoas (12 novos)
  { id: 'pessoa-curto-preto-claro', label: 'Curto Preto', category: 'pessoas', kind: 'png', src: './assets/avatares/pessoas/pessoa-curto-preto-claro.png' },
  { id: 'pessoa-curto-castanho-medio', label: 'Curto Castanho', category: 'pessoas', kind: 'png', src: './assets/avatares/pessoas/pessoa-curto-castanho-medio.png' },
  { id: 'pessoa-curto-preto-escuro', label: 'Curto Escuro', category: 'pessoas', kind: 'png', src: './assets/avatares/pessoas/pessoa-curto-preto-escuro.png' },
  { id: 'pessoa-longo-loiro-claro', label: 'Longo Loiro', category: 'pessoas', kind: 'png', src: './assets/avatares/pessoas/pessoa-longo-loiro-claro.png' },
  { id: 'pessoa-longo-castanho-escuro', label: 'Longo Castanho', category: 'pessoas', kind: 'png', src: './assets/avatares/pessoas/pessoa-longo-castanho-escuro.png' },
  { id: 'pessoa-longo-rosa-claro', label: 'Longo Rosa', category: 'pessoas', kind: 'png', src: './assets/avatares/pessoas/pessoa-longo-rosa-claro.png' },
  { id: 'pessoa-coquinhos-preto-escuro', label: 'Coquinhos Preto', category: 'pessoas', kind: 'png', src: './assets/avatares/pessoas/pessoa-coquinhos-preto-escuro.png' },
  { id: 'pessoa-coquinhos-roxo-medio', label: 'Coquinhos Roxo', category: 'pessoas', kind: 'png', src: './assets/avatares/pessoas/pessoa-coquinhos-roxo-medio.png' },
  { id: 'pessoa-espetado-ruivo-claro', label: 'Espetado Ruivo', category: 'pessoas', kind: 'png', src: './assets/avatares/pessoas/pessoa-espetado-ruivo-claro.png' },
  { id: 'pessoa-espetado-azul-medio', label: 'Espetado Azul', category: 'pessoas', kind: 'png', src: './assets/avatares/pessoas/pessoa-espetado-azul-medio.png' },
  { id: 'pessoa-franjinha-branco-claro', label: 'Franjinha Branco', category: 'pessoas', kind: 'png', src: './assets/avatares/pessoas/pessoa-franjinha-branco-claro.png' },
  { id: 'pessoa-gorro-castanho-medio', label: 'Gorro Natalino', category: 'pessoas', kind: 'png', src: './assets/avatares/pessoas/pessoa-gorro-castanho-medio.png' },

  // Natal (10 novos + 20 legados + santa)
  { id: 'natal-papai-noel', label: 'Papai Noel 16-Bit', category: 'natal', kind: 'png', src: './assets/avatares/natal/natal-papai-noel.png' },
  { id: 'natal-elfo', label: 'Elfo', category: 'natal', kind: 'png', src: './assets/avatares/natal/natal-elfo.png' },
  { id: 'natal-rena', label: 'Rena', category: 'natal', kind: 'png', src: './assets/avatares/natal/natal-rena.png' },
  { id: 'natal-biscoito', label: 'Biscoito 16-Bit', category: 'natal', kind: 'png', src: './assets/avatares/natal/natal-biscoito.png' },
  { id: 'natal-boneco-neve', label: 'Boneco 16-Bit', category: 'natal', kind: 'png', src: './assets/avatares/natal/natal-boneco-neve.png' },
  { id: 'natal-pinguim-azul', label: 'Pinguim Azul', category: 'natal', kind: 'png', src: './assets/avatares/natal/natal-pinguim-azul.png' },
  { id: 'natal-pinguim-rosa', label: 'Pinguim Rosa', category: 'natal', kind: 'png', src: './assets/avatares/natal/natal-pinguim-rosa.png' },
  { id: 'natal-pinguim-preto', label: 'Pinguim Preto', category: 'natal', kind: 'png', src: './assets/avatares/natal/natal-pinguim-preto.png' },
  { id: 'natal-estrela-dourado', label: 'Estrela Dourada', category: 'natal', kind: 'png', src: './assets/avatares/natal/natal-estrela-dourado.png' },
  { id: 'natal-estrela-azul', label: 'Estrela Azul', category: 'natal', kind: 'png', src: './assets/avatares/natal/natal-estrela-azul.png' },
  { id: 'pinguim-gorro', label: 'Pinguim', category: 'natal', kind: 'png', src: './assets/natal/pinguim-gorro.png' },
  { id: 'boneco-neve', label: 'Boneco de Neve', category: 'natal', kind: 'png', src: './assets/natal/boneco-neve.png' },
  { id: 'arcade-natalino', label: 'Arcade', category: 'natal', kind: 'png', src: './assets/natal/arcade-natalino.png' },
  { id: 'estrela', label: 'Estrela', category: 'natal', kind: 'png', src: './assets/natal/estrela.png' },
  { id: 'presentes', label: 'Presentes', category: 'natal', kind: 'png', src: './assets/natal/presentes.png' },
  { id: 'treno', label: 'Trenó', category: 'natal', kind: 'png', src: './assets/natal/treno.png' },
  { id: 'casa-gengibre', label: 'Casa de Gengibre', category: 'natal', kind: 'png', src: './assets/natal/casa-gengibre.png' },
  { id: 'gengibre', label: 'Biscoito', category: 'natal', kind: 'png', src: './assets/natal/gengibre.png' },
  { id: 'chocolate', label: 'Chocolate', category: 'natal', kind: 'png', src: './assets/natal/chocolate.png' },
  { id: 'bengala', label: 'Bengala', category: 'natal', kind: 'png', src: './assets/natal/bengala.png' },
  { id: 'meia', label: 'Meia', category: 'natal', kind: 'png', src: './assets/natal/meia.png' },
  { id: 'bola-vermelha', label: 'Bola Vermelha', category: 'natal', kind: 'png', src: './assets/natal/bola-vermelha.png' },
  { id: 'bola-dourada', label: 'Bola Dourada', category: 'natal', kind: 'png', src: './assets/natal/bola-dourada.png' },
  { id: 'bola-verde', label: 'Bola Verde', category: 'natal', kind: 'png', src: './assets/natal/bola-verde.png' },
  { id: 'bola-azul', label: 'Bola Azul', category: 'natal', kind: 'png', src: './assets/natal/bola-azul.png' },
  { id: 'gala-champanhe', label: 'Champanhe', category: 'natal', kind: 'png', src: './assets/natal/gala-champanhe.png' },
  { id: 'taca', label: 'Taça', category: 'natal', kind: 'png', src: './assets/natal/taca.png' },
  { id: 'globo', label: 'Globo de Neve', category: 'natal', kind: 'png', src: './assets/natal/globo.png' },
  { id: 'iglu', label: 'Iglu', category: 'natal', kind: 'png', src: './assets/natal/iglu.png' },
  { id: 'lareira', label: 'Lareira', category: 'natal', kind: 'png', src: './assets/natal/lareira.png' },
  { id: 'santa', label: 'Papai Noel', category: 'natal', kind: 'svg-santa' },

  // Terror (10 novos + terror-lua legado)
  { id: 'terror-caveira', label: 'Caveira', category: 'terror', kind: 'png', src: './assets/avatares/terror/terror-caveira.png' },
  { id: 'terror-caveira-sangue', label: 'Caveira Sangrenta', category: 'terror', kind: 'png', src: './assets/avatares/terror/terror-caveira-sangue.png' },
  { id: 'terror-abobora', label: 'Abóbora', category: 'terror', kind: 'png', src: './assets/avatares/terror/terror-abobora.png' },
  { id: 'terror-abobora-brilho', label: 'Abóbora Brilhante', category: 'terror', kind: 'png', src: './assets/avatares/terror/terror-abobora-brilho.png' },
  { id: 'terror-fantasma-branco', label: 'Fantasma Branco', category: 'terror', kind: 'png', src: './assets/avatares/terror/terror-fantasma-branco.png' },
  { id: 'terror-fantasma-lilas', label: 'Fantasma Lilás', category: 'terror', kind: 'png', src: './assets/avatares/terror/terror-fantasma-lilas.png' },
  { id: 'terror-fantasma-vermelho', label: 'Fantasma Vermelho', category: 'terror', kind: 'png', src: './assets/avatares/terror/terror-fantasma-vermelho.png' },
  { id: 'terror-morcego-preto', label: 'Morcego Preto', category: 'terror', kind: 'png', src: './assets/avatares/terror/terror-morcego-preto.png' },
  { id: 'terror-morcego-vermelho', label: 'Morcego Vermelho', category: 'terror', kind: 'png', src: './assets/avatares/terror/terror-morcego-vermelho.png' },
  { id: 'terror-morcego-roxo', label: 'Morcego Roxo', category: 'terror', kind: 'png', src: './assets/avatares/terror/terror-morcego-roxo.png' },
  { id: 'terror-lua', label: 'Lua de Sangue', category: 'terror', kind: 'svg-terror' },
];
const AVATAR_BY_ID = new Map(AVATAR_CATALOG.map((item) => [item.id, item]));
const SVG_NS = 'http://www.w3.org/2000/svg';

const SANTA_SVG_RECTS = [
  [4, 1, 8, 3, '#D22B2B'],
  [3, 4, 10, 2, '#E8F3FF'],
  [4, 6, 8, 5, '#F2C9A0'],
  [5, 7, 2, 2, '#060A18'],
  [9, 7, 2, 2, '#060A18'],
  [3, 11, 10, 4, '#3FA34D'],
];

const TERROR_MOON_SVG_RECTS = [
  [5, 2, 6, 1, '#E0243C'],
  [3, 3, 10, 2, '#D2192E'],
  [2, 5, 12, 6, '#B3121F'],
  [3, 11, 10, 2, '#8A0A15'],
  [5, 13, 6, 1, '#5C0810'],
  [5, 3, 3, 1, '#FF6B78'],
  [4, 4, 2, 1, '#FF6B78'],
  [10, 5, 2, 2, '#7A0912'],
  [4, 10, 2, 1, '#5C0810'],
  [2, 6, 2, 1, '#080305'],
  [13, 6, 2, 1, '#080305'],
  [7, 6, 1, 1, '#080305'],
  [9, 6, 1, 1, '#080305'],
  [1, 7, 5, 1, '#080305'],
  [7, 7, 3, 1, '#080305'],
  [11, 7, 5, 1, '#080305'],
  [2, 8, 13, 1, '#080305'],
  [4, 9, 9, 1, '#080305'],
  [7, 10, 3, 1, '#080305'],
  [8, 11, 1, 1, '#080305'],
  [7, 8, 1, 1, '#FFE37A'],
  [9, 8, 1, 1, '#FFE37A'],
];

export let profileSprite = null;
const peerSprites = new Map();
export function findSprite(id) {
  return profileSprite?.id === id ? profileSprite.recipe : peerSprites.get(id);
}
export function normalizeAvatarId(raw) {
  const clean = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (findSprite(clean)) return clean;
  if (AVATAR_BY_ID.has(clean)) return clean;
  return DEFAULT_AVATAR_ID;
}

export function getAvatarLabel(raw) {
  const id = normalizeAvatarId(raw);
  if (findSprite(id)) return 'Meu avatar Kami';
  if (id === 'santa') return 'Papai Noel';
  return AVATAR_BY_ID.get(id)?.label || 'Pinguim';
}

export function getAvatarCategory(raw) {
  const id = normalizeAvatarId(raw);
  const cat = AVATAR_BY_ID.get(id)?.category;
  return AVATAR_CATEGORIES.includes(cat) ? cat : 'natal';
}

function createPixelSvg(rects, sizePx = 22) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'avatar-sprite');
  svg.setAttribute('width', String(sizePx));
  svg.setAttribute('height', String(sizePx));
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('shape-rendering', 'crispEdges');
  svg.setAttribute('aria-hidden', 'true');
  for (const [x, y, w, h, fill] of rects) {
    const rect = document.createElementNS(SVG_NS, 'rect');
    rect.setAttribute('x', String(x));
    rect.setAttribute('y', String(y));
    rect.setAttribute('width', String(w));
    rect.setAttribute('height', String(h));
    rect.setAttribute('fill', fill);
    svg.appendChild(rect);
  }
  return svg;
}

// Só receitas de pixel art validadas podem representar um avatar personalizado.
export function setProfileSprite(recipe) {
  profileSprite = recipe ? { id: spriteId(recipe), recipe } : null;
}

export function rememberPeerAvatar(id, raw) {
  if (typeof id !== 'string' || !/^kami-[0-9a-f]{8}$/.test(id) || !raw || findSprite(id)) return false;
  const recipe = readSprite(raw);
  if (!recipe || spriteId(recipe) !== id) return false;
  if (peerSprites.size >= 32) peerSprites.delete(peerSprites.keys().next().value);
  peerSprites.set(id, recipe);
  return true;
}

// A identidade da pergunta vem do host. Perguntas antigas sem ID nunca são
// associadas por apelido, que pode ser repetido na sala.
export function questionIdentity(client, msg) {
  const id = typeof msg.peerId === 'string' ? msg.peerId : '';
  const isLocal = Boolean(id && id === client?.localPeerId);
  const peerId = isLocal || client?.peers?.has(id) ? id : '';
  const avatarId = typeof msg.avatarId === 'string' ? msg.avatarId : '';
  return { peerId, isLocal, avatarId };
}

export function resolveChatAvatar(client, { isLocal, peerId, avatarId } = {}, localId = client?.avatarId) {
  if (isLocal || peerId === 'self' || (peerId && peerId === client?.localPeerId)) {
    return normalizeAvatarId(localId);
  }
  return normalizeAvatarId(avatarId || client?.peers?.get(peerId)?.avatarId);
}

export function createAvatarElement(rawId, sizePx = 22) {
  const id = normalizeAvatarId(rawId);
  const recipe = findSprite(id);
  let el;
  if (recipe) el = spriteCanvas(recipe, sizePx);
  else if (id === 'terror-lua') el = createPixelSvg(TERROR_MOON_SVG_RECTS, sizePx);
  else if (id === 'santa') el = createPixelSvg(SANTA_SVG_RECTS, sizePx);
  else {
    el = document.createElement('img');
    el.src = AVATAR_BY_ID.get(id).src;
    el.width = el.height = sizePx;
    el.alt = getAvatarLabel(id);
    el.draggable = false;
  }
  el.classList.add('avatar-sprite');
  el.dataset.avatarId = id;
  el.setAttribute('aria-hidden', 'true');
  return el;
}

// A janela do overlay tem outro contexto JS. Só buscar receitas de avatares
// que estiverem visíveis, sem duplicar imagens no fluxo de telemetria.
export function openAvatarBridge(activeIds) {
  if (typeof BroadcastChannel !== 'function') return null;
  const channel = new BroadcastChannel('kamihub.profile-avatar');
  channel.onmessage = ({ data }) => {
    const id = data?.id;
    if (typeof id !== 'string' || !/^kami-[0-9a-f]{8}$/.test(id)) return;
    if (activeIds) {
      if (!data.request || !activeIds().includes(id)) return;
      const recipe = findSprite(id);
      if (recipe) channel.postMessage({ id, recipe });
    } else if (rememberPeerAvatar(id, data.recipe)) {
      for (const el of document.querySelectorAll('[data-await-avatar]')) {
        if (el.dataset.awaitAvatar === id) el.replaceWith(createAvatarElement(id, 16));
      }
    }
  };
  return channel;
}

export function overlayAvatar(id, channel) {
  const el = createAvatarElement(id, 16);
  if (channel && typeof id === 'string' && /^kami-[0-9a-f]{8}$/.test(id) && !findSprite(id)) {
    el.dataset.awaitAvatar = id;
    channel.postMessage({ request: true, id });
  }
  return el;
}
