// Mascotes da Sala — interação social 16-bit entre os mascotes vestidos dos participantes.
// Somente efeitos visuais e sincronização de visual; nunca altera carteiras ou inventários.
import { drawLook } from './wardrobe-art.js?v=151';
import { species, validLook } from './wardrobe-view.js?v=151';

export const PET_SPECIES = Object.freeze(['bunny', 'penguin', 'cat', 'fox', 'bat']);

export const PET_INTERACTIONS = Object.freeze([
  Object.freeze({
    id: 'carinho',
    label: '♥ Carinho',
    verb: 'fez carinho no mascote de',
    verbAll: 'fez carinho nos mascotes de toda a sala',
    icon: '♥',
    mood: 'happy',
    particle: '♥',
    bubble: 'Que carinho bom! ♥',
    accent: '#ff6b9d',
    motion: 'hop',
  }),
  Object.freeze({
    id: 'petisco',
    label: '🍪 Petisco',
    verb: 'dividiu um petisco com',
    verbAll: 'dividiu petiscos com toda a sala',
    icon: '🍪',
    mood: 'eating',
    particle: '🍪',
    bubble: 'Nham nham! Delícia!',
    accent: '#f5c84c',
    motion: 'toss',
  }),
  Object.freeze({
    id: 'bolinha',
    label: '⚽ Bolinha',
    verb: 'jogou bolinha com',
    verbAll: 'jogou bolinha com toda a sala',
    icon: '⚽',
    mood: 'happy',
    particle: '⚽',
    bubble: 'Peguei! Joga de novo!',
    accent: '#68e1fd',
    motion: 'ball',
  }),
  Object.freeze({
    id: 'toca_aqui',
    label: '🙌 Toca aqui!',
    verb: 'deu um toca-aqui em',
    verbAll: 'deu um toca-aqui em toda a sala',
    icon: '🙌',
    mood: 'happy',
    particle: '★',
    bubble: 'Toca aqui! Mandou bem!',
    accent: '#7af59b',
    motion: 'clap',
  }),
  Object.freeze({
    id: 'cocegas',
    label: '😆 Cócegas',
    verb: 'fez cócegas em',
    verbAll: 'fez cócegas em todos os mascotes',
    icon: '😆',
    mood: 'happy',
    particle: '✦',
    bubble: 'Haha paraa, que cócegas!',
    accent: '#ffd166',
    motion: 'wiggle',
  }),
  Object.freeze({
    id: 'danca',
    label: '🎵 Dançar',
    verb: 'puxou um duelo de dança com',
    verbAll: 'puxou um duelo de dança com toda a sala',
    icon: '🎵',
    mood: 'happy',
    particle: '♪',
    bubble: 'Bora dançar nesse ritmo! ♪',
    accent: '#c792ea',
    motion: 'dance',
  }),
  Object.freeze({
    id: 'susto',
    label: '👻 Susto',
    verb: 'deu um sustinho engraçado em',
    verbAll: 'deu um sustinho engraçado em toda a sala',
    icon: '👻',
    mood: 'scared',
    particle: '!',
    bubble: 'Aaaah! Que susto!',
    accent: '#ff6b81',
    motion: 'spook',
  }),
  Object.freeze({
    id: 'presentinho',
    label: '✨ Mimo',
    verb: 'mandou um brilho especial para',
    verbAll: 'mandou um brilho especial para toda a sala',
    icon: '✨',
    mood: 'happy',
    particle: '✨',
    bubble: 'Uau! Adorei o mimo! ✨',
    accent: '#8ef6ff',
    motion: 'sparkle',
  }),
]);

const INTERACTION_MAP = new Map(PET_INTERACTIONS.map(item => [item.id, item]));
const SPECIES_SET = new Set(PET_SPECIES);
const PEER_RE = /^[A-Za-z0-9_-]{1,64}$/;
const UNSAFE_TEXT = /[\u0000-\u001f\u007f-\u009f<>\u202a-\u202e\u2066-\u2069]/gu;
const OUTGOING_COOLDOWN_MS = 750;
const INCOMING_INTERACT_COOLDOWN_MS = 600;
const INCOMING_SYNC_COOLDOWN_MS = 90;
const INCOMING_HELLO_COOLDOWN_MS = 450;
const MAX_PEERS = 32;

const isPlainObject = v => !!v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype;
const hasExactKeys = (obj, keys) =>
  isPlainObject(obj) && Object.keys(obj).length === keys.length && keys.every(k => Object.hasOwn(obj, k));

export function getPetInteraction(id) {
  return typeof id === 'string' ? INTERACTION_MAP.get(id) ?? null : null;
}

export function cleanLabel(name, fallback = 'Amigo') {
  const s = String(name ?? '').replace(UNSAFE_TEXT, '').trim();
  return [...s].slice(0, 24).join('') || fallback;
}

export function fallbackSpeciesForPeer(peerId) {
  const raw = String(peerId || 'kami');
  let hash = 0;
  for (let i = 0; i < raw.length; i++) hash = ((hash * 31) + raw.charCodeAt(i)) >>> 0;
  return PET_SPECIES[hash % PET_SPECIES.length];
}

export function normalizePetLook(raw, fallbackSpecies = 'bunny') {
  const safeSpecies = SPECIES_SET.has(fallbackSpecies) ? fallbackSpecies : 'bunny';
  if (!raw || typeof raw !== 'object') {
    return { species: safeSpecies, stage: 1, look: {} };
  }
  const sp = SPECIES_SET.has(raw.species) ? raw.species : safeSpecies;
  const rawStage = Number.isInteger(raw.stage) ? raw.stage : Number.isInteger(raw.level) ? raw.level : 1;
  const stage = Math.max(1, Math.min(4, rawStage));
  const look = validLook(raw.look) ? { ...raw.look } : {};
  return { species: sp, stage, look };
}

export function validPetSocialPacket(p) {
  if (!isPlainObject(p) || typeof p.op !== 'string') return false;
  if (p.op === 'hello') {
    return hasExactKeys(p, ['op']);
  }
  if (p.op === 'sync') {
    return hasExactKeys(p, ['op', 'species', 'stage', 'look']) &&
      typeof p.species === 'string' && SPECIES_SET.has(p.species) &&
      Number.isInteger(p.stage) && p.stage >= 1 && p.stage <= 4 &&
      validLook(p.look);
  }
  if (p.op === 'interact') {
    return hasExactKeys(p, ['op', 'target', 'action']) &&
      typeof p.target === 'string' && (p.target === 'all' || PEER_RE.test(p.target)) &&
      typeof p.action === 'string' && INTERACTION_MAP.has(p.action);
  }
  return false;
}

export function formatInteractionText(actorName, targetName, actionId, isAll = false) {
  const item = getPetInteraction(actionId);
  const who = cleanLabel(actorName, 'Alguém');
  if (!item) return `${who} interagiu com a sala!`;
  if (isAll) return `${who} ${item.verbAll}!`;
  const whom = cleanLabel(targetName, 'um amigo');
  return `${who} ${item.verb} ${whom}!`;
}

// Gate puro de entrada por par — respeita limites e impede flood remoto.
export function petSocialGate(clock = () => performance.now()) {
  const seen = new Map();
  return {
    allow(peerId, packet) {
      if (typeof peerId !== 'string' || !PEER_RE.test(peerId) || !validPetSocialPacket(packet)) return false;
      const now = clock();
      const record = seen.get(peerId) || {};
      const cooldown = packet.op === 'interact'
        ? INCOMING_INTERACT_COOLDOWN_MS
        : packet.op === 'sync'
          ? INCOMING_SYNC_COOLDOWN_MS
          : INCOMING_HELLO_COOLDOWN_MS;
      const prev = record[packet.op] ?? -Infinity;
      if (now - prev < cooldown) return false;
      if (!seen.has(peerId) && seen.size >= MAX_PEERS) return false;
      record[packet.op] = now;
      seen.set(peerId, record);
      return true;
    },
    prune(activeIds) {
      for (const id of seen.keys()) {
        if (!activeIds.has(id)) seen.delete(id);
      }
    },
    clear() {
      seen.clear();
    },
  };
}

function el(parent, tag, cls = '', text = '', id = '') {
  const node = document.createElement(tag);
  if (id) node.id = id;
  if (cls) node.className = cls;
  if (tag === 'button') node.type = 'button';
  if (text) node.textContent = text;
  if (parent) parent.append(node);
  return node;
}

function createPetCanvas(size = 84, cls = 'ps-canvas') {
  const cv = document.createElement('canvas');
  cv.className = cls;
  cv.width = size;
  cv.height = size;
  cv.style.imageRendering = 'pixelated';
  cv.setAttribute('aria-hidden', 'true');
  return cv;
}

function paintPet(canvas, pet, action, frame, theme) {
  if (!canvas || !pet) return;
  const safeTheme = theme === 'terror' ? 'terror' : 'natal';
  const safeAction = ['idle', 'happy', 'eating', 'sleeping', 'scared'].includes(action) ? action : 'idle';
  const safeFrame = ((frame % 4) + 4) % 4;
  const key = `${pet.species}|${safeAction}|${safeFrame}|${safeTheme}|${JSON.stringify(pet.look || {})}`;
  if (canvas.dataset.paintKey === key) return;
  canvas.dataset.paintKey = key;
  drawLook(canvas, { species: pet.species, action: safeAction, frame: safeFrame, theme: safeTheme }, pet.look || {});
}

export function mountPetSocial(ctx) {
  const abort = new AbortController();
  const { signal } = abort;
  const gate = petSocialGate();
  const remotePets = new Map();
  const recentFeed = [];
  const motion = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };

  let destroyed = false;
  let selectedTarget = 'all';
  let lastOutgoingAt = -Infinity;
  let lastBroadcastKey = '';
  let syncTimer = 0;
  let animTimer = 0;
  let toastTimer = 0;
  let arenaFxTimer = 0;
  let cooldownTimer = 0;
  let frame = 0;
  let unreadCount = 0;
  let activePlay = null; // { actorId, targetId, actionId, until, text }
  let rosterSignature = '';
  const cardCanvases = new Map();

  const getTheme = () => (ctx.getTheme?.() === 'terror' ? 'terror' : 'natal');
  const isStill = () => Boolean(ctx.isEco?.() || motion.matches || document.hidden);
  const localId = () => ctx.getClient?.()?.localPeerId || 'local';

  function localPetData() {
    const raw = ctx.getLocalPetLook?.();
    return normalizePetLook(raw, 'bunny');
  }

  function buildRoomPets() {
    const list = [];
    const participants = ctx.getParticipants?.() || [];
    const myId = localId();
    const myLook = localPetData();
    const seenIds = new Set();

    const localEntry = participants.find(p => p.id === myId);
    const localName = cleanLabel(localEntry?.name || ctx.getClient?.()?.displayName || 'Você', 'Você');
    seenIds.add(myId);
    list.push({
      peerId: myId,
      name: localName,
      isLocal: true,
      species: myLook.species,
      stage: myLook.stage,
      look: { ...myLook.look },
      synced: true,
      speaking: Boolean(localEntry?.speaking),
      subject: { species: myLook.species, action: 'idle', frame: 0, gear: 'none' },
      openInteract: () => open(myId),
    });

    for (const participant of participants) {
      if (!participant?.id || seenIds.has(participant.id)) continue;
      seenIds.add(participant.id);
      const synced = remotePets.get(participant.id);
      const fallback = fallbackSpeciesForPeer(participant.id);
      const data = synced
        ? { species: synced.species, stage: synced.stage, look: { ...synced.look } }
        : { species: fallback, stage: 1, look: {} };
      list.push({
        peerId: participant.id,
        name: cleanLabel(participant.name, 'Convidado'),
        isLocal: false,
        species: data.species,
        stage: data.stage,
        look: data.look,
        synced: Boolean(synced),
        speaking: Boolean(participant.speaking),
        subject: { species: data.species, action: 'idle', frame: 0, gear: 'none' },
        openInteract: () => open(participant.id),
      });
    }
    return list;
  }

  // Botão na barra social
  const openBtn = el(ctx.toolbar, 'button', 'ps-toolbar-btn', '🐾 Mascotes da Sala', 'pet-social-open');
  openBtn.title = 'Ver e brincar com os mascotes vestidos da sala';
  openBtn.setAttribute('aria-haspopup', 'dialog');

  const unreadPill = el(openBtn, 'span', 'ps-unread', '');
  unreadPill.hidden = true;

  // Camada flutuante no palco para notificações e partículas ao vivo
  const stageLayer = el(ctx.stage || document.body, 'div', 'ps-stage-layer');
  stageLayer.setAttribute('aria-live', 'polite');

  const toast = el(stageLayer, 'div', 'ps-toast');
  toast.hidden = true;
  const toastCanvas = createPetCanvas(56, 'ps-toast-canvas');
  const toastTextWrap = el(toast, 'div', 'ps-toast-copy');
  const toastTitle = el(toastTextWrap, 'strong', 'ps-toast-title');
  const toastBubble = el(toastTextWrap, 'span', 'ps-toast-bubble');
  toast.prepend(toastCanvas);

  const stageParticles = el(stageLayer, 'div', 'ps-particles');
  stageParticles.setAttribute('aria-hidden', 'true');

  // Modal 16-bit principal
  const dialog = el(document.body, 'dialog', 'ps-dialog', '', 'pet-social-dialog');
  dialog.setAttribute('aria-labelledby', 'pet-social-title');

  const head = el(dialog, 'header', 'ps-head');
  const titleWrap = el(head, 'div', 'ps-title-wrap');
  el(titleWrap, 'h2', 'ps-title', '🐾 Mascotes da Sala', 'pet-social-title');
  const countSubtitle = el(titleWrap, 'span', 'ps-subtitle', '1 mascote na sala');
  const closeBtn = el(head, 'button', 'ps-close', '×');
  closeBtn.setAttribute('aria-label', 'Fechar Mascotes da Sala');

  const body = el(dialog, 'div', 'ps-body');

  // Seção 1: Lista de mascotes
  const rosterSection = el(body, 'section', 'ps-section');
  const rosterHead = el(rosterSection, 'div', 'ps-section-head');
  el(rosterHead, 'h3', 'ps-section-title', 'Turma na sala');
  const rosterHint = el(rosterHead, 'span', 'ps-hint', 'Escolha um mascote para brincar');
  const rosterGrid = el(rosterSection, 'div', 'ps-roster');
  rosterGrid.setAttribute('role', 'group');
  rosterGrid.setAttribute('aria-label', 'Mascotes dos participantes');

  // Seção 2: Mini-Arena de Brincadeiras
  const arenaSection = el(body, 'section', 'ps-section ps-arena-section');
  const arenaHead = el(arenaSection, 'div', 'ps-section-head');
  el(arenaHead, 'h3', 'ps-section-title', 'Mini-Arena de Brincadeiras');
  const targetBadge = el(arenaHead, 'span', 'ps-target-badge', 'Alvo: Todos na sala');

  const arena = el(arenaSection, 'div', 'ps-arena');
  const arenaBubble = el(arena, 'div', 'ps-arena-bubble');
  arenaBubble.hidden = true;
  const arenaStage = el(arena, 'div', 'ps-arena-stage');
  const arenaFx = el(arena, 'div', 'ps-arena-fx');
  arenaFx.setAttribute('aria-hidden', 'true');

  // Seção 3: 8 Ações animadas
  const actionsSection = el(body, 'section', 'ps-section');
  const actionsHead = el(actionsSection, 'div', 'ps-section-head');
  const actionsHeading = el(actionsHead, 'h3', 'ps-section-title', 'Brincadeiras e mimos');
  const cooldownLabel = el(actionsHead, 'span', 'ps-cooldown', 'Pronto para brincar');

  const actionsGrid = el(actionsSection, 'div', 'ps-actions');
  const actionButtons = new Map();
  for (const item of PET_INTERACTIONS) {
    const btn = el(actionsGrid, 'button', 'ps-action-btn');
    btn.dataset.action = item.id;
    btn.style.setProperty('--ps-accent', item.accent);
    const labelSpan = el(btn, 'span', 'ps-action-label', item.label);
    btn.title = `Enviar ${item.label}`;
    btn.setAttribute('aria-label', item.label);
    btn.addEventListener('click', () => triggerInteraction(item.id), { signal });
    actionButtons.set(item.id, { btn, labelSpan });
  }

  // Feed recente da sala
  const feedList = el(body, 'div', 'ps-feed');
  feedList.setAttribute('aria-label', 'Últimas interações');

  function updateUnreadBadge() {
    if (unreadCount > 0 && !dialog.open) {
      unreadPill.textContent = unreadCount > 9 ? '9+' : String(unreadCount);
      unreadPill.hidden = false;
      openBtn.dataset.unread = 'true';
    } else {
      unreadPill.hidden = true;
      openBtn.dataset.unread = 'false';
    }
  }

  function renderFeed() {
    feedList.replaceChildren();
    if (!recentFeed.length) {
      el(feedList, 'span', 'ps-feed-empty', 'Clique em uma brincadeira acima para animar os mascotes da sala!');
      return;
    }
    for (const entry of recentFeed.slice(0, 4)) {
      const row = el(feedList, 'div', 'ps-feed-item');
      el(row, 'span', 'ps-feed-icon', entry.icon);
      el(row, 'span', 'ps-feed-text', entry.text);
    }
  }

  function pushFeed(icon, text) {
    recentFeed.unshift({ icon, text, at: Date.now() });
    if (recentFeed.length > 8) recentFeed.length = 8;
    if (dialog.open) renderFeed();
  }

  function spawnParticles(container, item, count = 10) {
    if (isStill() || !container) return;
    container.replaceChildren();
    const total = Math.max(4, Math.min(12, count));
    for (let i = 0; i < total; i++) {
      const p = el(container, 'span', 'ps-particle ps-motion-' + item.motion, item.particle);
      const spread = ((i / Math.max(1, total - 1)) * 78) + 11;
      p.style.left = spread.toFixed(1) + '%';
      p.style.setProperty('--ps-delay', (i * 55) + 'ms');
      p.style.setProperty('--ps-drift', ((i % 2 === 0 ? -1 : 1) * (10 + (i % 4) * 7)) + 'px');
      p.style.setProperty('--ps-accent', item.accent);
      container.append(p);
    }
  }

  function showStageCelebration(actorPet, item, lineText) {
    if (destroyed) return;
    clearTimeout(toastTimer);
    const theme = getTheme();
    paintPet(toastCanvas, actorPet, item.mood, 1, theme);
    toastTitle.textContent = lineText;
    toastBubble.textContent = `“${item.bubble}”`;
    toast.style.setProperty('--ps-accent', item.accent);
    toast.dataset.motion = item.motion;
    toast.hidden = false;
    spawnParticles(stageParticles, item, item.motion === 'ball' ? 6 : 10);
    toastTimer = setTimeout(() => {
      toast.hidden = true;
      stageParticles.replaceChildren();
    }, 3400);
  }

  function renderArena(pets) {
    const theme = getTheme();
    const now = performance.now();
    if (activePlay && now >= activePlay.until) {
      activePlay = null;
      arena.dataset.motion = '';
      arenaBubble.hidden = true;
    }

    const me = pets.find(p => p.isLocal) || pets[0];
    const targetPeer = selectedTarget === 'all' ? null : pets.find(p => p.peerId === selectedTarget);
    const showList = selectedTarget === 'all'
      ? pets.slice(0, 4)
      : targetPeer && !targetPeer.isLocal
        ? [me, targetPeer]
        : [me];

    const arenaKey = showList.map(p => `${p.peerId}:${p.species}:${JSON.stringify(p.look)}`).join('|');
    if (arenaStage.dataset.key !== arenaKey) {
      arenaStage.dataset.key = arenaKey;
      arenaStage.replaceChildren();
      for (let i = 0; i < showList.length; i++) {
        const pet = showList[i];
        const actorWrap = el(arenaStage, 'div', 'ps-arena-actor');
        actorWrap.dataset.peerId = pet.peerId;
        actorWrap.dataset.side = showList.length === 2 ? (i === 0 ? 'left' : 'right') : 'group';
        const cv = createPetCanvas(84, 'ps-arena-canvas');
        actorWrap.append(cv);
        el(actorWrap, 'span', 'ps-arena-name', pet.isLocal ? `${pet.name} (Você)` : pet.name);
      }
    }

    const playItem = activePlay ? getPetInteraction(activePlay.actionId) : null;
    for (const node of arenaStage.children) {
      const pet = showList.find(p => p.peerId === node.dataset.peerId);
      if (!pet) continue;
      const cv = node.querySelector('canvas');
      const reacting = Boolean(
        playItem && (
          activePlay.targetId === 'all' ||
          activePlay.targetId === pet.peerId ||
          activePlay.actorId === pet.peerId
        )
      );
      const mood = reacting
        ? (playItem.id === 'susto' && activePlay.actorId === pet.peerId && activePlay.targetId !== pet.peerId ? 'happy' : playItem.mood)
        : (theme === 'terror' ? 'scared' : 'idle');
      node.dataset.reacting = reacting ? 'true' : 'false';
      paintPet(cv, pet, mood, frame, theme);
    }

    if (targetPeer) {
      targetBadge.textContent = targetPeer.isLocal
        ? 'Alvo: Seu mascote'
        : `Alvo: Mascote de ${targetPeer.name}`;
      actionsHeading.textContent = targetPeer.isLocal
        ? 'Mimar seu mascote'
        : `Brincar com ${targetPeer.name}`;
    } else {
      targetBadge.textContent = 'Alvo: Todos na sala';
      actionsHeading.textContent = 'Brincar com toda a sala';
    }
  }

  function renderRoster(pets) {
    const theme = getTheme();
    if (selectedTarget !== 'all' && !pets.some(p => p.peerId === selectedTarget)) {
      const firstFriend = pets.find(p => !p.isLocal);
      selectedTarget = firstFriend ? firstFriend.peerId : 'all';
    }

    const total = pets.length;
    countSubtitle.textContent = total === 1
      ? '1 mascote na sala · convide amigos para brincar junto!'
      : `${total} mascotes conectados na sala`;

    const sig = JSON.stringify([
      selectedTarget,
      theme,
      pets.map(p => [p.peerId, p.name, p.species, p.stage, p.synced, p.speaking, p.look]),
    ]);

    if (rosterSignature !== sig) {
      rosterSignature = sig;
      cardCanvases.clear();
      rosterGrid.replaceChildren();

      // Cartão especial "Todos na sala"
      const allCard = el(rosterGrid, 'button', 'ps-card ps-card-all');
      allCard.dataset.target = 'all';
      allCard.setAttribute('aria-pressed', String(selectedTarget === 'all'));
      el(allCard, 'span', 'ps-all-icon', '✨');
      el(allCard, 'strong', 'ps-card-name', 'Todos na sala');
      el(allCard, 'span', 'ps-card-meta', `${total} ${total === 1 ? 'mascote' : 'mascotes'}`);
      el(allCard, 'span', 'ps-card-tag', 'Brincadeira em grupo');
      allCard.addEventListener('click', () => {
        selectedTarget = 'all';
        rosterSignature = '';
        renderModal();
      }, { signal });

      for (const pet of pets) {
        const card = el(rosterGrid, 'button', 'ps-card');
        card.dataset.target = pet.peerId;
        card.dataset.local = String(pet.isLocal);
        card.dataset.speaking = String(pet.speaking);
        card.setAttribute('aria-pressed', String(selectedTarget === pet.peerId));

        const cv = createPetCanvas(84, 'ps-card-canvas');
        card.append(cv);
        cardCanvases.set(pet.peerId, { cv, pet });

        const info = el(card, 'div', 'ps-card-info');
        el(info, 'strong', 'ps-card-name', pet.isLocal ? `${pet.name} (Você)` : pet.name);
        const speciesName = species[pet.species] || pet.species;
        el(info, 'span', 'ps-card-meta', `${speciesName} · ${'★'.repeat(pet.stage)}`);

        const itemCount = Object.keys(pet.look || {}).length;
        const tagText = pet.isLocal
          ? (itemCount ? `Seu look · ${itemCount} ${itemCount === 1 ? 'peça' : 'peças'}` : 'Seu mascote')
          : pet.synced
            ? (itemCount ? `Vestido · ${itemCount} ${itemCount === 1 ? 'peça' : 'peças'}` : 'Ao vivo')
            : 'Visual padrão';
        el(info, 'span', 'ps-card-tag', tagText);

        card.addEventListener('click', () => {
          selectedTarget = pet.peerId;
          rosterSignature = '';
          renderModal();
        }, { signal });
      }
    }

    // Atualiza quadro animado dos mascotes nos cards
    const playItem = activePlay && performance.now() < activePlay.until ? getPetInteraction(activePlay.actionId) : null;
    for (const [peerId, entry] of cardCanvases) {
      const reacting = Boolean(playItem && (activePlay.targetId === 'all' || activePlay.targetId === peerId));
      const mood = reacting ? playItem.mood : (theme === 'terror' ? 'scared' : 'idle');
      paintPet(entry.cv, entry.pet, mood, frame, theme);
    }
  }

  function renderModal() {
    if (destroyed || !dialog.open) return;
    const pets = buildRoomPets();
    renderRoster(pets);
    renderArena(pets);
    renderFeed();
    scheduleAnim();
  }

  function scheduleAnim() {
    clearTimeout(animTimer);
    animTimer = 0;
    if (destroyed || !dialog.open || isStill()) return;
    const fast = Boolean(activePlay && performance.now() < activePlay.until);
    animTimer = setTimeout(() => {
      animTimer = 0;
      frame = (frame + 1) % 4;
      renderModal();
    }, fast ? 185 : 480);
  }

  function performVisualPlay(actorId, targetId, actionId, showOnStage) {
    const item = getPetInteraction(actionId);
    if (!item) return;
    const pets = buildRoomPets();
    const actor = pets.find(p => p.peerId === actorId) || pets[0];
    const target = targetId === 'all' ? null : pets.find(p => p.peerId === targetId);
    const actorLabel = actor?.isLocal ? 'Você' : (actor?.name || 'Alguém');
    const targetLabel = target?.isLocal ? 'Você' : (target?.name || 'um amigo');
    const text = formatInteractionText(actorLabel, targetLabel, actionId, targetId === 'all');

    activePlay = {
      actorId,
      targetId,
      actionId,
      text,
      until: performance.now() + 2600,
    };

    pushFeed(item.icon, text);

    if (dialog.open) {
      arenaBubble.textContent = `${item.icon} ${text} — “${item.bubble}”`;
      arenaBubble.style.setProperty('--ps-accent', item.accent);
      arenaBubble.hidden = false;
      arena.dataset.motion = item.motion;
      spawnParticles(arenaFx, item, 10);
      clearTimeout(arenaFxTimer);
      arenaFxTimer = setTimeout(() => {
        arenaFx.replaceChildren();
        arena.dataset.motion = '';
      }, 2400);
      frame = 0;
      renderModal();
    }

    if (showOnStage) {
      showStageCelebration(actor || localPetData(), item, text);
    }
  }

  function setCooldownState(busy) {
    cooldownLabel.textContent = busy ? 'Aguarde um instante…' : 'Pronto para brincar';
    cooldownLabel.dataset.busy = String(busy);
    for (const { btn } of actionButtons.values()) {
      btn.disabled = busy;
    }
  }

  function triggerInteraction(actionId) {
    if (destroyed) return;
    const item = getPetInteraction(actionId);
    if (!item) return;
    const now = performance.now();
    if (now - lastOutgoingAt < OUTGOING_COOLDOWN_MS) return;
    lastOutgoingAt = now;

    setCooldownState(true);
    clearTimeout(cooldownTimer);
    cooldownTimer = setTimeout(() => setCooldownState(false), OUTGOING_COOLDOWN_MS);

    const pets = buildRoomPets();
    const myId = localId();
    const target = selectedTarget === 'all' || pets.some(p => p.peerId === selectedTarget) ? selectedTarget : 'all';

    // Envia para a sala se há amigos ou se o alvo não é apenas local
    const packet = { op: 'interact', target, action: item.id };
    if (validPetSocialPacket(packet) && pets.length > 1) {
      ctx.send?.(packet);
    }

    performVisualPlay(myId, target, item.id, !dialog.open);
  }

  function broadcastSync(peerId, force = false) {
    if (destroyed) return;
    const data = localPetData();
    const packet = { op: 'sync', species: data.species, stage: data.stage, look: data.look };
    if (!validPetSocialPacket(packet)) return;
    const key = JSON.stringify(packet);
    if (peerId) {
      ctx.send?.(packet, peerId);
      return;
    }
    if (!force && key === lastBroadcastKey) return;
    if (ctx.send?.(packet)) lastBroadcastKey = key;
  }

  function scheduleSyncBroadcast() {
    clearTimeout(syncTimer);
    syncTimer = setTimeout(() => {
      syncTimer = 0;
      broadcastSync(undefined, false);
    }, 180);
  }

  function notifyPetsChanged() {
    if (typeof window !== 'undefined' && typeof CustomEvent === 'function') {
      window.dispatchEvent(new CustomEvent('kami-room-pets-change', { detail: { count: remotePets.size + 1 } }));
    }
  }

  function open(targetPeerId) {
    if (destroyed) return;
    ctx.closeToolbar?.();
    const pets = buildRoomPets();
    if (typeof targetPeerId === 'string' && (targetPeerId === 'all' || pets.some(p => p.peerId === targetPeerId))) {
      selectedTarget = targetPeerId;
    } else if (selectedTarget === localId() || (selectedTarget !== 'all' && !pets.some(p => p.peerId === selectedTarget))) {
      const friend = pets.find(p => !p.isLocal);
      selectedTarget = friend ? friend.peerId : 'all';
    }
    unreadCount = 0;
    updateUnreadBadge();
    rosterSignature = '';
    if (!dialog.open) dialog.showModal();
    broadcastSync(undefined, false);
    renderModal();
  }

  function sync(peerId) {
    if (destroyed) return;
    if (peerId) {
      ctx.send?.({ op: 'hello' }, peerId);
      broadcastSync(peerId, true);
    } else {
      ctx.send?.({ op: 'hello' });
      broadcastSync(undefined, true);
    }
  }

  function receive(peer, payload) {
    if (destroyed || !peer?.id || !PEER_RE.test(peer.id)) return false;
    const client = ctx.getClient?.();
    if (client?.peers && client.peers.get(peer.id) !== peer) return false;
    if (!gate.allow(peer.id, payload)) return false;

    if (payload.op === 'hello') {
      broadcastSync(peer.id, true);
      return true;
    }

    if (payload.op === 'sync') {
      if (!remotePets.has(peer.id) && remotePets.size >= MAX_PEERS) return false;
      remotePets.set(peer.id, {
        species: payload.species,
        stage: payload.stage,
        look: { ...payload.look },
        updatedAt: Date.now(),
      });
      rosterSignature = '';
      notifyPetsChanged();
      if (dialog.open) renderModal();
      return true;
    }

    if (payload.op === 'interact') {
      const myId = localId();
      const targetsMe = payload.target === 'all' || payload.target === myId;
      const pets = buildRoomPets();
      const validTarget = payload.target === 'all' || pets.some(p => p.peerId === payload.target);
      if (!validTarget) return false;

      if (targetsMe && !dialog.open) {
        unreadCount = Math.min(99, unreadCount + 1);
        updateUnreadBadge();
      }
      performVisualPlay(peer.id, payload.target, payload.action, targetsMe || !dialog.open);
      return true;
    }

    return false;
  }

  function refresh() {
    if (destroyed) return;
    const participants = ctx.getParticipants?.() || [];
    const activeIds = new Set(participants.map(p => p.id));
    let removed = false;
    for (const id of remotePets.keys()) {
      if (!activeIds.has(id)) {
        remotePets.delete(id);
        removed = true;
      }
    }
    gate.prune(activeIds);
    if (removed) {
      rosterSignature = '';
      notifyPetsChanged();
    }
    scheduleSyncBroadcast();
    if (dialog.open) renderModal();
  }

  function getRoomPets() {
    return buildRoomPets();
  }

  openBtn.addEventListener('click', () => open(), { signal });
  closeBtn.addEventListener('click', () => dialog.close(), { signal });
  dialog.addEventListener('keydown', e => {
    e.stopPropagation();
    if (e.key === 'Escape') dialog.close();
  }, { signal });
  dialog.addEventListener('close', () => {
    clearTimeout(animTimer);
    animTimer = 0;
  }, { signal });
  dialog.addEventListener('click', e => {
    if (e.target === dialog) dialog.close();
  }, { signal });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      clearTimeout(animTimer);
      animTimer = 0;
    } else if (dialog.open) {
      renderModal();
    }
  }, { signal });

  // Anuncia nosso mascote ao montar na sala
  scheduleSyncBroadcast();

  return {
    open,
    sync,
    receive,
    refresh,
    getRoomPets,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      abort.abort();
      clearTimeout(syncTimer);
      clearTimeout(animTimer);
      clearTimeout(toastTimer);
      clearTimeout(arenaFxTimer);
      clearTimeout(cooldownTimer);
      gate.clear();
      remotePets.clear();
      if (dialog.open) dialog.close();
      dialog.remove();
      openBtn.remove();
      stageLayer.remove();
    },
  };
}
