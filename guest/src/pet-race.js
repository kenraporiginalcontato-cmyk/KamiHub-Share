// Corrida de Mascotes — Mini-jogo 16-bit sincronizado P2P com os mascotes vestidos da sala.
// O anfitrião comanda a simulação determinística; convidados torcem ao vivo no canal social.
import { drawLook } from './wardrobe-art.js?v=170';
import { species, validLook } from './wardrobe-view.js?v=170';

export const RACE_TRACKS = Object.freeze([
  Object.freeze({ id: 'nevasca', name: 'Nevasca Turbo', bg: '#13244a', lane: '#1c3468', accent: '#68e1fd' }),
  Object.freeze({ id: 'fliperama', name: 'Fliperama 1999', bg: '#1f1038', lane: '#301a54', accent: '#f5c84c' }),
  Object.freeze({ id: 'castelo', name: 'Castelo Assombrado', bg: '#240c16', lane: '#3b1525', accent: '#ff6b81' }),
  Object.freeze({ id: 'doceria', name: 'Doceria Pixel', bg: '#2d1633', lane: '#46224f', accent: '#ff9de2' }),
]);

export const RACE_EVENTS = Object.freeze(['banana', 'vento', 'turbo', 'soneca', 'atalho']);

const TRACK_MAP = new Map(RACE_TRACKS.map(t => [t.id, t]));
const EVENT_SET = new Set(RACE_EVENTS);
const SPECIES_LIST = Object.freeze(['bunny', 'penguin', 'cat', 'fox', 'bat']);
const SPECIES_SET = new Set(SPECIES_LIST);
const HEX32_RE = /^[0-9a-f]{32}$/;
const PEER_RE = /^[A-Za-z0-9_-]{1,64}$/;
const UNSAFE_TEXT = /[\u0000-\u001f\u007f-\u009f<>\u202a-\u202e\u2066-\u2069]/gu;
const EVENT_META = Object.freeze({
  banana: Object.freeze({ icon: '🍌', line: 'escorregou numa casca de banana!' }),
  vento: Object.freeze({ icon: '💨', line: 'pegou um vento a favor!' }),
  turbo: Object.freeze({ icon: '⚡', line: 'disparou no turbo relâmpago!' }),
  soneca: Object.freeze({ icon: '💤', line: 'tirou uma sonequinha na pista!' }),
  atalho: Object.freeze({ icon: '★', line: 'achou um atalho pixelado!' }),
});
const TRACK_FLAVOR = Object.freeze({
  nevasca: 'Pista gelada com flocos',
  fliperama: 'Neon e velocidade 1999',
  castelo: 'Lua rubra e sustos',
  doceria: 'Granulado e açúcar turbo',
});

export const BOT_RACERS = Object.freeze([
  Object.freeze({
    id: 'bot-pipoca',
    name: 'Pipoca Turbo',
    species: 'fox',
    look: Object.freeze({ head: 'bone', face: 'neon', outfit: 'jaqueta', neck: 'faixa' }),
    bot: true,
  }),
  Object.freeze({
    id: 'bot-nevasca',
    name: 'Bola de Neve',
    species: 'penguin',
    look: Object.freeze({ head: 'gorro', face: 'neve', outfit: 'sueter', neck: 'sino' }),
    bot: true,
  }),
  Object.freeze({
    id: 'bot-conde',
    name: 'Conde Pixel',
    species: 'bat',
    look: Object.freeze({ head: 'cartola', face: 'monoculo', outfit: 'mago', extra: 'abobora' }),
    bot: true,
  }),
  Object.freeze({
    id: 'bot-mochi',
    name: 'Mochi Estelar',
    species: 'cat',
    look: Object.freeze({ head: 'lunar', outfit: 'kimono', ears: 'estrela', extra: 'varinha' }),
    bot: true,
  }),
  Object.freeze({
    id: 'bot-relampago',
    name: 'Coelho Faísca',
    species: 'bunny',
    look: Object.freeze({ head: 'coroa', face: 'escuro', neck: 'laco', extra: 'asas' }),
    bot: true,
  }),
]);

const isPlainObject = v => !!v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype;
const hasExactKeys = (obj, keys) =>
  isPlainObject(obj) && Object.keys(obj).length === keys.length && keys.every(k => Object.hasOwn(obj, k));
const isIntIn = (n, min, max) => Number.isInteger(n) && n >= min && n <= max;

function validPlainName(s) {
  return typeof s === 'string' && s.trim().length > 0 && [...s].length <= 24 && !UNSAFE_TEXT.test(s);
}

function cleanName(name, fallback = 'Corredor') {
  const s = String(name ?? '').replace(UNSAFE_TEXT, '').trim();
  return [...s].slice(0, 24).join('') || fallback;
}

function validRacer(r) {
  return hasExactKeys(r, ['id', 'name', 'species', 'look', 'bot']) &&
    typeof r.id === 'string' && PEER_RE.test(r.id) &&
    validPlainName(r.name) &&
    typeof r.species === 'string' && SPECIES_SET.has(r.species) &&
    validLook(r.look) &&
    typeof r.bot === 'boolean';
}

function validRacers(list) {
  if (!Array.isArray(list) || list.length < 1 || list.length > 4) return false;
  const ids = new Set();
  for (const r of list) {
    if (!validRacer(r) || ids.has(r.id)) return false;
    ids.add(r.id);
  }
  return true;
}

export function validPetRacePacket(p) {
  if (!isPlainObject(p) || typeof p.op !== 'string') return false;
  if (p.op === 'hello') return hasExactKeys(p, ['op']);
  if (typeof p.raceId !== 'string' || !HEX32_RE.test(p.raceId)) return false;

  switch (p.op) {
    case 'lobby':
      return hasExactKeys(p, ['op', 'raceId', 'track', 'racers']) &&
        typeof p.track === 'string' && TRACK_MAP.has(p.track) &&
        validRacers(p.racers);

    case 'start':
      return hasExactKeys(p, ['op', 'raceId', 'track', 'seed', 'racers']) &&
        typeof p.track === 'string' && TRACK_MAP.has(p.track) &&
        isIntIn(p.seed, 0, 0xffffffff) &&
        validRacers(p.racers);

    case 'cheer':
      return hasExactKeys(p, ['op', 'raceId', 'lane', 'power']) &&
        isIntIn(p.lane, 0, 3) &&
        isIntIn(p.power, 1, 3);

    case 'state':
      return hasExactKeys(p, ['op', 'raceId', 'tick', 'progress', 'finishOrder', 'eventLane', 'eventKind']) &&
        isIntIn(p.tick, 0, 6000) &&
        Array.isArray(p.progress) && p.progress.length === 4 &&
        p.progress.every(v => isIntIn(v, 0, 1000)) &&
        Array.isArray(p.finishOrder) && p.finishOrder.length <= 4 &&
        p.finishOrder.every(l => isIntIn(l, 0, 3)) &&
        new Set(p.finishOrder).size === p.finishOrder.length &&
        isIntIn(p.eventLane, -1, 3) &&
        typeof p.eventKind === 'string' && (p.eventKind === '' || EVENT_SET.has(p.eventKind));

    case 'stop':
      return hasExactKeys(p, ['op', 'raceId']);

    default:
      return false;
  }
}

export function createRaceRng(seed = 1) {
  let s = (Number(seed) >>> 0) || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createRaceSimulation(seed = 1, track = 'nevasca') {
  return {
    seed: (Number(seed) >>> 0),
    track: TRACK_MAP.has(track) ? track : 'nevasca',
    tick: 0,
    progress: [0, 0, 0, 0],
    boosts: [0, 0, 0, 0],
    cheerPower: [0, 0, 0, 0],
    stuns: [0, 0, 0, 0],
    surges: [0, 0, 0, 0],
    finishOrder: [],
    eventLane: -1,
    eventKind: '',
    done: false,
  };
}

export function applyRaceCheer(sim, lane, power) {
  if (!sim || sim.done || !isIntIn(lane, 0, 3) || !isIntIn(power, 1, 3)) return false;
  if (!Array.isArray(sim.cheerPower) || sim.cheerPower.length !== 4) sim.cheerPower = [0, 0, 0, 0];
  if (Array.isArray(sim.finishOrder) && sim.finishOrder.includes(lane)) return false;
  sim.cheerPower[lane] = Math.min(3, Math.max(sim.cheerPower[lane], power));
  return true;
}

export function cheerPowerForPosition(pos) {
  if (!Number.isFinite(pos)) return 1;
  const clamped = Math.max(0, Math.min(1, pos));
  if (clamped >= 0.38 && clamped <= 0.62) return 3;
  if (clamped >= 0.22 && clamped <= 0.78) return 2;
  return 1;
}

function safeRand(fn) {
  const v = Number(fn());
  if (!Number.isFinite(v)) return 0;
  if (v <= 0) return 0;
  if (v >= 1) return 0.99999994;
  return v;
}

// Passo puro e determinístico para as 4 raias (0..1000).
export function stepRaceSimulation(sim, rng) {
  if (!sim || typeof sim !== 'object') throw new TypeError('Simulação inválida');
  if (!Number.isInteger(sim.tick) || sim.tick < 0) sim.tick = 0;
  if (!Array.isArray(sim.progress) || sim.progress.length !== 4) sim.progress = [0, 0, 0, 0];
  if (!Array.isArray(sim.finishOrder)) sim.finishOrder = [];
  if (!Array.isArray(sim.boosts) || sim.boosts.length !== 4) sim.boosts = [0, 0, 0, 0];
  if (!Array.isArray(sim.cheerPower) || sim.cheerPower.length !== 4) sim.cheerPower = [0, 0, 0, 0];
  if (!Array.isArray(sim.stuns) || sim.stuns.length !== 4) sim.stuns = [0, 0, 0, 0];
  if (!Array.isArray(sim.surges) || sim.surges.length !== 4) sim.surges = [0, 0, 0, 0];

  sim.eventLane = -1;
  sim.eventKind = '';

  if (sim.done || sim.finishOrder.length >= 4) {
    sim.done = true;
    return sim;
  }

  const nextRand = typeof rng === 'function'
    ? () => safeRand(rng)
    : createRaceRng(((sim.seed ?? 1) ^ Math.imul(sim.tick + 1, 2654435761)) >>> 0);

  sim.tick = Math.min(6000, sim.tick + 1);

  const activeLanes = [];
  for (let i = 0; i < 4; i++) {
    if (!sim.finishOrder.includes(i) && sim.progress[i] < 1000) activeLanes.push(i);
  }

  // Evento aleatório divertido na pista
  const eligibleForEvent = activeLanes.filter(i => sim.progress[i] >= 40 && sim.progress[i] <= 940);
  const eventRoll = nextRand();
  if (eligibleForEvent.length > 0 && eventRoll < 0.065) {
    const lane = eligibleForEvent[Math.floor(nextRand() * eligibleForEvent.length)];
    const kind = RACE_EVENTS[Math.floor(nextRand() * RACE_EVENTS.length)];
    sim.eventLane = lane;
    sim.eventKind = kind;
    if (kind === 'banana') {
      sim.stuns[lane] = Math.max(sim.stuns[lane], 9);
      sim.progress[lane] = Math.max(0, sim.progress[lane] - 5);
    } else if (kind === 'soneca') {
      sim.stuns[lane] = Math.max(sim.stuns[lane], 11);
    } else if (kind === 'vento') {
      sim.surges[lane] = Math.max(sim.surges[lane], 10);
    } else if (kind === 'turbo') {
      sim.surges[lane] = Math.max(sim.surges[lane], 13);
      sim.progress[lane] = Math.min(1000, sim.progress[lane] + 12);
    } else if (kind === 'atalho') {
      sim.progress[lane] = Math.min(1000, sim.progress[lane] + 34);
    }
  }

  const maxProgress = Math.max(sim.progress[0], sim.progress[1], sim.progress[2], sim.progress[3]);
  const newlyFinished = [];

  for (let i = 0; i < 4; i++) {
    if (sim.finishOrder.includes(i)) {
      sim.progress[i] = 1000;
      continue;
    }
    if (sim.progress[i] >= 1000) {
      sim.progress[i] = 1000;
      newlyFinished.push({ lane: i, over: 1000 });
      continue;
    }

    let delta = 2 + Math.floor(nextRand() * 3); // 2, 3 ou 4

    // Leve recuperação para manter corridas disputadas até o final
    if (maxProgress - sim.progress[i] > 125 && nextRand() < 0.34) {
      delta += 1;
    }

    // Torcida interativa do jogador
    if (sim.cheerPower[i] > 0) {
      const power = Math.min(3, Math.floor(sim.cheerPower[i]));
      sim.cheerPower[i] = 0;
      sim.stuns[i] = 0; // A torcida acorda o mascote da soneca!
      sim.boosts[i] = Math.min(24, sim.boosts[i] + power * 4);
      delta += power * 4;
    }

    if (sim.boosts[i] > 0) {
      delta += 2;
      sim.boosts[i]--;
    }

    if (sim.surges[i] > 0) {
      delta += 3;
      sim.surges[i]--;
    }

    if (sim.stuns[i] > 0) {
      delta = 0;
      sim.stuns[i]--;
    }

    const rawNext = Math.round(sim.progress[i] + delta);
    if (rawNext >= 1000) {
      sim.progress[i] = 1000;
      newlyFinished.push({ lane: i, over: rawNext });
    } else {
      sim.progress[i] = Math.max(0, rawNext);
    }
  }

  newlyFinished.sort((a, b) => (b.over - a.over) || (a.lane - b.lane));
  for (const item of newlyFinished) {
    if (!sim.finishOrder.includes(item.lane)) sim.finishOrder.push(item.lane);
  }

  // Limite absoluto de segurança para garantir encerramento mesmo com RNG adverso
  if (sim.tick >= 6000 && sim.finishOrder.length < 4) {
    const rest = [0, 1, 2, 3]
      .filter(i => !sim.finishOrder.includes(i))
      .sort((a, b) => (sim.progress[b] - sim.progress[a]) || (a - b));
    for (const lane of rest) {
      sim.progress[lane] = 1000;
      sim.finishOrder.push(lane);
    }
  }

  sim.done = sim.finishOrder.length === 4;
  return sim;
}

function fallbackSpecies(id) {
  const s = String(id || 'kami');
  let h = 0;
  for (let i = 0; i < s.length; i++) h = ((h * 33) + s.charCodeAt(i)) >>> 0;
  return SPECIES_LIST[h % SPECIES_LIST.length];
}

export function buildRaceLineup({ roomPets = [], participants = [], localPeerId = 'local', localPet = null, botOffset = 0 } = {}) {
  const racers = [];
  const usedIds = new Set();

  const pushHuman = entry => {
    if (racers.length >= 4 || !entry?.id || !PEER_RE.test(entry.id) || usedIds.has(entry.id)) return;
    usedIds.add(entry.id);
    const sp = SPECIES_SET.has(entry.species) ? entry.species : fallbackSpecies(entry.id);
    const look = validLook(entry.look) ? { ...entry.look } : {};
    racers.push({
      id: entry.id,
      name: cleanName(entry.name, 'Jogador'),
      species: sp,
      look,
      bot: false,
    });
  };

  if (Array.isArray(roomPets) && roomPets.length > 0) {
    for (const pet of roomPets) {
      pushHuman({
        id: pet.peerId || pet.id,
        name: pet.name,
        species: pet.species,
        look: pet.look,
      });
    }
  }

  if (Array.isArray(participants) && participants.length > 0) {
    for (const p of participants) {
      if (usedIds.has(p.id)) continue;
      const isMe = p.id === localPeerId;
      pushHuman({
        id: p.id,
        name: p.name,
        species: isMe ? localPet?.species : undefined,
        look: isMe ? localPet?.look : {},
      });
    }
  }

  if (racers.length === 0) {
    const safeLocalId = PEER_RE.test(localPeerId) ? localPeerId : 'local';
    pushHuman({
      id: safeLocalId,
      name: 'Você',
      species: localPet?.species || 'bunny',
      look: localPet?.look || {},
    });
  }

  const startBot = ((Number(botOffset) || 0) % BOT_RACERS.length + BOT_RACERS.length) % BOT_RACERS.length;
  for (let i = 0; i < BOT_RACERS.length && racers.length < 4; i++) {
    const bot = BOT_RACERS[(startBot + i) % BOT_RACERS.length];
    if (usedIds.has(bot.id)) continue;
    usedIds.add(bot.id);
    racers.push({
      id: bot.id,
      name: bot.name,
      species: bot.species,
      look: { ...bot.look },
      bot: true,
    });
  }

  return racers;
}

function randomHex32() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < bytes.length; i++) out += bytes[i].toString(16).padStart(2, '0');
  return out;
}

function randomUint32() {
  return crypto.getRandomValues(new Uint32Array(1))[0];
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

// =========================================================================
// Renderizador 16-bit do Canvas da Corrida (680×320)
// =========================================================================

const CANVAS_W = 680;
const CANVAS_H = 320;
const SKY_H = 42;
const LANE_H = 66;
const START_X = 56;
const FINISH_X = 608;

function drawTrackBackdrop(g, track, scrollTick, theme) {
  g.fillStyle = track.bg;
  g.fillRect(0, 0, CANVAS_W, CANVAS_H);

  // Faixa de céu/topo 16-bit
  g.fillStyle = '#080b14';
  g.fillRect(0, 0, CANVAS_W, SKY_H);
  g.fillStyle = track.bg;
  g.fillRect(0, 0, CANVAS_W, SKY_H - 3);

  const drift = Math.floor(scrollTick * 1.4);

  if (track.id === 'nevasca') {
    // Montanhas geladas em pixel art
    g.fillStyle = '#1b356e';
    for (let x = -40; x < CANVAS_W + 60; x += 92) {
      const mx = x - (drift % 92);
      g.fillRect(mx + 22, 16, 48, 24);
      g.fillRect(mx + 32, 10, 28, 8);
      g.fillStyle = '#a9ebff';
      g.fillRect(mx + 36, 10, 20, 4);
      g.fillStyle = '#1b356e';
    }
    // Flocos de neve
    g.fillStyle = '#e7f8ff';
    for (let i = 0; i < 26; i++) {
      const fx = ((i * 59) + drift * (1 + (i % 2))) % CANVAS_W;
      const fy = ((i * 37) + Math.floor(scrollTick * 0.9)) % (CANVAS_H - 12);
      g.fillRect(fx, fy, i % 3 === 0 ? 3 : 2, i % 3 === 0 ? 3 : 2);
    }
  } else if (track.id === 'fliperama') {
    // Grade neon retrô anos 90
    g.fillStyle = '#f5c84c';
    for (let i = 0; i < 18; i++) {
      const sx = ((i * 73) - (drift % 73) + CANVAS_W) % CANVAS_W;
      const sy = 6 + ((i * 11) % 24);
      g.fillRect(sx, sy, 3, 3);
    }
    g.fillStyle = '#4a2480';
    for (let x = 0; x < CANVAS_W; x += 28) {
      g.fillRect((x - (drift % 28) + CANVAS_W) % CANVAS_W, 24, 2, 15);
    }
    g.fillStyle = '#68e1fd';
    g.fillRect(0, SKY_H - 5, CANVAS_W, 2);
  } else if (track.id === 'castelo') {
    // Lua de sangue + ameias do castelo
    g.fillStyle = '#ff6b81';
    g.fillRect(584, 6, 26, 26);
    g.fillStyle = '#ff9aa8';
    g.fillRect(588, 10, 8, 8);
    g.fillStyle = '#12060b';
    for (let x = 0; x < CANVAS_W; x += 34) {
      const bx = (x - Math.floor(drift * 0.5) % 34 + CANVAS_W) % CANVAS_W;
      g.fillRect(bx, 22, 18, 18);
      g.fillRect(bx + 18, 28, 16, 12);
    }
    // Morceguinhos / faíscas
    g.fillStyle = theme === 'terror' ? '#ff4757' : '#ff99ac';
    for (let i = 0; i < 12; i++) {
      const ex = ((i * 67) + drift) % CANVAS_W;
      const ey = 8 + ((i * 17) % 22);
      g.fillRect(ex, ey, 4, 2);
    }
  } else {
    // Doceria Pixel: pirulitos e granulados coloridos
    const sprinkles = ['#ff9de2', '#f5c84c', '#68e1fd', '#7af59b'];
    for (let x = 18; x < CANVAS_W; x += 64) {
      const lx = (x - (drift % 64) + CANVAS_W) % CANVAS_W;
      g.fillStyle = '#f7f9ff';
      g.fillRect(lx + 6, 20, 3, 18);
      g.fillStyle = sprinkles[(x / 64) % sprinkles.length | 0];
      g.fillRect(lx, 8, 15, 14);
      g.fillStyle = '#ffffff';
      g.fillRect(lx + 3, 11, 4, 4);
    }
  }

  // Borda entre céu e pista
  g.fillStyle = '#080b14';
  g.fillRect(0, SKY_H - 3, CANVAS_W, 3);
  g.fillStyle = track.accent;
  g.fillRect(0, SKY_H, CANVAS_W, 2);

  // 4 raias horizontais
  for (let i = 0; i < 4; i++) {
    const y = SKY_H + 4 + i * LANE_H;
    g.fillStyle = i % 2 === 0 ? track.lane : track.bg;
    g.fillRect(0, y, CANVAS_W, LANE_H - 2);

    // Divisória tracejada entre raias
    g.fillStyle = '#080b14';
    g.fillRect(0, y + LANE_H - 2, CANVAS_W, 2);
    g.fillStyle = 'rgba(247, 249, 255, 0.22)';
    for (let dx = 64; dx < FINISH_X; dx += 28) {
      g.fillRect(dx, y + LANE_H - 4, 14, 2);
    }
  }

  // Marcadores de distância (25%, 50%, 75%)
  g.fillStyle = 'rgba(247, 249, 255, 0.14)';
  for (const frac of [0.25, 0.5, 0.75]) {
    const mx = Math.round(START_X + (FINISH_X - START_X) * frac);
    g.fillRect(mx, SKY_H + 4, 2, LANE_H * 4);
  }

  // Faixa de largada
  g.fillStyle = track.accent;
  g.fillRect(START_X, SKY_H + 4, 4, LANE_H * 4);

  // Linha de chegada quadriculada 16-bit
  const sq = 8;
  for (let row = 0; row < Math.ceil((LANE_H * 4) / sq); row++) {
    for (let col = 0; col < 3; col++) {
      g.fillStyle = (row + col) % 2 === 0 ? '#f7f9ff' : '#080b14';
      g.fillRect(FINISH_X + col * sq, SKY_H + 4 + row * sq, sq, sq);
    }
  }
  g.fillStyle = '#f5c84c';
  g.fillRect(FINISH_X - 3, SKY_H + 2, 3, LANE_H * 4 + 4);
  g.fillRect(FINISH_X + 24, SKY_H + 2, 3, LANE_H * 4 + 4);
}

export function mountPetRace(ctx) {
  const abort = new AbortController();
  const { signal } = abort;
  const spriteCache = new Map();
  const rewardedIds = new Set();
  const cheerLimits = new Map();
  const motion = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };

  let destroyed = false;
  let phase = 'lobby'; // 'lobby' | 'race' | 'podium'
  let soloMode = false;
  let selectedTrack = RACE_TRACKS[0].id;
  let botOffset = 0;
  let raceId = '';
  let racers = [];
  let sim = null;
  let rng = null;
  let displayProgress = [0, 0, 0, 0];
  let activeFloats = []; // { lane, icon, until }
  let activeCheers = [0, 0, 0, 0]; // timestamps until cheer halo ends
  let visualStunUntil = [0, 0, 0, 0];
  let visualBoostUntil = [0, 0, 0, 0];
  let countdownUntil = 0;
  let simTimer = 0;
  let rafId = 0;
  let lastBroadcastTick = -1;
  let cheerReadyAt = 0;
  let cheerBarPos = 0.5;
  let cheerDir = 1;
  let lastCheerFrameAt = 0;
  let lastCheerFeedbackUntil = 0;
  let lastTicker = 'Escolha a pista e prepare a torcida!';
  let scrollTick = 0;
  let lobbySignature = '';

  const isHost = () => (typeof ctx.isHost === 'function' ? !!ctx.isHost() : ctx.isHost !== false);
  const localId = () => ctx.getClient?.()?.localPeerId || 'local';
  const getTheme = () => (ctx.getTheme?.() === 'terror' ? 'terror' : 'natal');
  const peerCount = () => (ctx.getParticipants?.() || []).length;

  function myLaneIndex() {
    const id = localId();
    const idx = racers.findIndex(r => r.id === id);
    return idx >= 0 ? idx : 0;
  }

  function currentTrackObj() {
    return TRACK_MAP.get(selectedTrack) || RACE_TRACKS[0];
  }

  function getCachedSprite(racer, action, frame, theme) {
    const key = `${racer.species}|${action}|${frame}|${theme}|${JSON.stringify(racer.look)}`;
    let cv = spriteCache.get(key);
    if (!cv) {
      if (spriteCache.size > 160) spriteCache.clear();
      cv = document.createElement('canvas');
      cv.width = 80;
      cv.height = 80;
      drawLook(cv, { species: racer.species, action, frame, theme }, racer.look);
      spriteCache.set(key, cv);
    }
    return cv;
  }

  // Botão na barra social
  const openBtn = el(ctx.toolbar, 'button', 'pr-toolbar-btn', '🏇 Corrida de Mascotes', 'pet-race-open');
  openBtn.title = 'Abrir Corrida de Mascotes 16-bit';
  openBtn.setAttribute('aria-haspopup', 'dialog');

  // Chamada flutuante no palco quando o anfitrião inicia uma corrida
  const callBtn = el(ctx.stage || document.body, 'button', 'pr-stage-call', '🏇 Corrida de Mascotes ao vivo! Entrar', 'pet-race-call');
  callBtn.hidden = true;

  // Modal 16-bit
  const dialog = el(document.body, 'dialog', 'pr-dialog', '', 'pet-race-dialog');
  dialog.setAttribute('aria-labelledby', 'pet-race-title');

  const head = el(dialog, 'header', 'pr-head');
  const titleWrap = el(head, 'div', 'pr-title-wrap');
  el(titleWrap, 'h2', 'pr-title', '🏇 Corrida de Mascotes', 'pet-race-title');
  const modePill = el(titleWrap, 'span', 'pr-mode-pill', 'Lobby da pista');
  const closeBtn = el(head, 'button', 'pr-close', '×');
  closeBtn.setAttribute('aria-label', 'Fechar Corrida de Mascotes');

  const body = el(dialog, 'div', 'pr-body');

  // === VIEW 1: LOBBY ===
  const lobbyView = el(body, 'section', 'pr-view pr-lobby');
  const tracksLabel = el(lobbyView, 'h3', 'pr-heading', 'Escolha a pista 16-bit');
  const tracksGrid = el(lobbyView, 'div', 'pr-tracks');
  tracksGrid.setAttribute('role', 'group');
  tracksGrid.setAttribute('aria-label', 'Pistas de corrida');
  const trackButtons = new Map();
  for (const track of RACE_TRACKS) {
    const btn = el(tracksGrid, 'button', 'pr-track-card');
    btn.dataset.track = track.id;
    btn.style.setProperty('--pr-bg', track.bg);
    btn.style.setProperty('--pr-lane', track.lane);
    btn.style.setProperty('--pr-accent', track.accent);
    el(btn, 'span', 'pr-track-swatch');
    el(btn, 'strong', 'pr-track-name', track.name);
    el(btn, 'span', 'pr-track-flavor', TRACK_FLAVOR[track.id] || '');
    btn.addEventListener('click', () => {
      if (!canControlLobby()) return;
      selectedTrack = track.id;
      syncLobbyToRoom();
      renderLobby();
    }, { signal });
    trackButtons.set(track.id, btn);
  }

  el(lobbyView, 'h3', 'pr-heading', 'Corredores nas 4 raias');
  const lineupGrid = el(lobbyView, 'div', 'pr-grid');
  const lobbyNote = el(lobbyView, 'p', 'pr-note', '');

  const lobbyActions = el(lobbyView, 'div', 'pr-actions');
  const startBtn = el(lobbyActions, 'button', 'pr-btn pr-btn-primary', '🏁 Iniciar Corrida!', 'pet-race-start');
  const shuffleBtn = el(lobbyActions, 'button', 'pr-btn', '🎲 Trocar Bots');
  const soloBtn = el(lobbyActions, 'button', 'pr-btn', '🏃 Treinar Solo');
  soloBtn.hidden = true;

  // === VIEW 2: CORRIDA ===
  const raceView = el(body, 'section', 'pr-view pr-race');
  raceView.hidden = true;

  const ticker = el(raceView, 'div', 'pr-ticker', lastTicker);
  ticker.setAttribute('aria-live', 'polite');

  const canvasWrap = el(raceView, 'div', 'pr-canvas-wrap');
  const raceCanvas = el(canvasWrap, 'canvas', 'pr-canvas');
  raceCanvas.width = CANVAS_W;
  raceCanvas.height = CANVAS_H;
  raceCanvas.setAttribute('aria-label', 'Pista da corrida de mascotes');
  const raceCtx = raceCanvas.getContext('2d');

  // Barra interativa de torcida
  const cheerBox = el(raceView, 'div', 'pr-cheer-box');
  const cheerMeta = el(cheerBox, 'div', 'pr-cheer-meta');
  const cheerTitle = el(cheerMeta, 'strong', 'pr-cheer-title', 'Torcida Turbo (Espaço)');
  const cheerStatus = el(cheerMeta, 'span', 'pr-cheer-status', 'Acerte a zona verde para +3 turbo!');

  const cheerTrack = el(cheerBox, 'div', 'pr-cheer-track');
  el(cheerTrack, 'span', 'pr-zone-yellow');
  el(cheerTrack, 'span', 'pr-zone-green');
  const cheerNeedle = el(cheerTrack, 'span', 'pr-cheer-needle');

  const cheerRow = el(cheerBox, 'div', 'pr-cheer-row');
  const cheerBtn = el(cheerRow, 'button', 'pr-btn pr-btn-cheer', '🔥 Gritar Torcida!', 'pet-race-cheer');
  const stopBtn = el(cheerRow, 'button', 'pr-btn pr-btn-danger', 'Parar Corrida');

  // === VIEW 3: PÓDIO ===
  const podiumView = el(body, 'section', 'pr-view pr-podium');
  podiumView.hidden = true;

  const podiumBanner = el(podiumView, 'div', 'pr-podium-banner');
  const podiumTitle = el(podiumBanner, 'h3', 'pr-podium-title', '🏆 Fim da Corrida!');
  const podiumReward = el(podiumBanner, 'span', 'pr-podium-reward', '');

  const podiumStage = el(podiumView, 'div', 'pr-podium-stage');
  const fourthLine = el(podiumView, 'div', 'pr-fourth');

  const podiumActions = el(podiumView, 'div', 'pr-actions');
  const replayBtn = el(podiumActions, 'button', 'pr-btn pr-btn-primary', '🔁 Jogar de Novo', 'pet-race-replay');
  const doneCloseBtn = el(podiumActions, 'button', 'pr-btn', 'Fechar');

  function canControlLobby() {
    return isHost() || peerCount() <= 1 || soloMode;
  }

  function refreshLocalLineup() {
    const pets = ctx.getRoomPets?.() || [];
    const participants = ctx.getParticipants?.() || [];
    const localPet = ctx.getLocalPetLook?.() || null;
    if (soloMode) {
      const mePet = pets.find(p => p.isLocal) || null;
      const myName = mePet?.name || participants.find(p => p.id === localId())?.name || ctx.getClient?.()?.displayName || 'Você';
      racers = buildRaceLineup({
        roomPets: [{
          peerId: localId(),
          name: myName,
          species: mePet?.species || localPet?.species || 'bunny',
          look: mePet?.look || localPet?.look || {},
        }],
        participants: [],
        localPeerId: localId(),
        localPet,
        botOffset,
      });
    } else {
      racers = buildRaceLineup({
        roomPets: pets,
        participants,
        localPeerId: localId(),
        localPet,
        botOffset,
      });
    }
  }

  function showPhase(nextPhase) {
    phase = nextPhase;
    lobbyView.hidden = phase !== 'lobby';
    raceView.hidden = phase !== 'race';
    podiumView.hidden = phase !== 'podium';
    openBtn.dataset.live = String(phase === 'race');

    const track = currentTrackObj();
    if (phase === 'lobby') {
      modePill.textContent = soloMode ? 'Treino Solo' : peerCount() > 1 ? 'Lobby da Sala' : 'Prática Solo (1 + 3 Bots)';
    } else if (phase === 'race') {
      modePill.textContent = `${track.name} · Ao vivo`;
    } else {
      modePill.textContent = `Pódio · ${track.name}`;
    }
    if (phase !== 'race') callBtn.hidden = true;
  }

  function syncLobbyToRoom(targetPeerId) {
    if (destroyed || soloMode || !isHost() || peerCount() <= 1) return;
    if (!raceId) raceId = randomHex32();
    refreshLocalLineup();
    const packet = { op: 'lobby', raceId, track: selectedTrack, racers };
    if (validPetRacePacket(packet)) ctx.send?.(packet, targetPeerId);
  }

  function renderLobby() {
    if (destroyed) return;
    if (canControlLobby()) refreshLocalLineup();
    const theme = getTheme();
    const controlsEnabled = canControlLobby();

    for (const [id, btn] of trackButtons) {
      btn.setAttribute('aria-pressed', String(id === selectedTrack));
      btn.disabled = !controlsEnabled;
    }

    const sig = JSON.stringify([selectedTrack, theme, controlsEnabled, soloMode, racers]);
    if (lobbySignature !== sig) {
      lobbySignature = sig;
      lineupGrid.replaceChildren();
      const myId = localId();

      for (let i = 0; i < racers.length; i++) {
        const racer = racers[i];
        const card = el(lineupGrid, 'div', 'pr-racer-slot');
        const isMe = !racer.bot && racer.id === myId;
        card.dataset.me = String(isMe);
        card.dataset.bot = String(racer.bot);

        el(card, 'span', 'pr-lane-num', `Raia ${i + 1}`);
        const cv = el(card, 'canvas', 'pr-slot-canvas');
        cv.width = 64;
        cv.height = 64;
        drawLook(cv, { species: racer.species, action: 'idle', frame: 0, theme }, racer.look);
        el(card, 'strong', 'pr-slot-name', isMe ? `${racer.name} (Você)` : racer.name);
        el(card, 'span', 'pr-slot-species', species[racer.species] || racer.species);
        el(card, 'span', 'pr-slot-badge', racer.bot ? 'Bot Kami' : isMe ? 'Seu Mascote' : 'Amigo');
      }
    }

    const humans = racers.filter(r => !r.bot).length;
    startBtn.hidden = !controlsEnabled;
    shuffleBtn.hidden = !controlsEnabled || humans >= 4;
    soloBtn.hidden = controlsEnabled;
    tracksLabel.textContent = controlsEnabled ? 'Escolha a pista 16-bit' : 'Pista selecionada pelo anfitrião';

    if (controlsEnabled) {
      lobbyNote.textContent = soloMode || peerCount() <= 1
        ? 'Modo prático: seu mascote vestido corre contra 3 bots estilizados da Kami!'
        : `${humans} ${humans === 1 ? 'mascote da sala' : 'mascotes da sala'} prontos · os lugares vagos são preenchidos por bots Kami.`;
    } else {
      lobbyNote.textContent = 'Aguardando o anfitrião iniciar a corrida da sala — ou clique em Treinar Solo!';
    }
  }

  function setTicker(text) {
    lastTicker = text;
    if (ticker.textContent !== text) ticker.textContent = text;
  }

  function stopLoops() {
    clearInterval(simTimer);
    simTimer = 0;
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  }

  function emitGameEndReward(finishedRaceId, won) {
    if (!HEX32_RE.test(finishedRaceId) || rewardedIds.has(finishedRaceId)) return;
    rewardedIds.add(finishedRaceId);
    if (typeof window !== 'undefined' && typeof CustomEvent === 'function') {
      window.dispatchEvent(new CustomEvent('kami-game-end', {
        detail: { id: finishedRaceId, won: Boolean(won), bonus: Boolean(won) },
      }));
    }
  }

  function showPodium() {
    stopLoops();
    showPhase('podium');
    const order = (sim?.finishOrder?.length === 4 ? sim.finishOrder : [0, 1, 2, 3]).slice(0, 4);
    const myLane = myLaneIndex();
    const myRank = order.indexOf(myLane) + 1;
    const won = myRank === 1;
    const winner = racers[order[0]];
    const theme = getTheme();

    podiumTitle.textContent = won
      ? `🏆 Vitória! ${winner?.name || 'Seu mascote'} conquistou o 1º lugar!`
      : `🏁 ${winner?.name || 'Corredor'} venceu! Você ficou em ${myRank}º lugar.`;

    const alreadyRewarded = rewardedIds.has(raceId);
    emitGameEndReward(raceId, won);
    podiumReward.textContent = alreadyRewarded
      ? 'Recompensa já registrada para esta corrida.'
      : won
        ? '🪙 +15 Kami Coins (participação + bônus vitória)!'
        : '🪙 +10 Kami Coins pela corrida!';

    podiumStage.replaceChildren();
    // Ordem visual clássica de pódio: 2º (esquerda), 1º (centro alto), 3º (direita)
    const visualOrder = [
      { rank: 2, lane: order[1], cls: 'pr-step-2', medal: '🥈 2º' },
      { rank: 1, lane: order[0], cls: 'pr-step-1', medal: '👑 1º' },
      { rank: 3, lane: order[2], cls: 'pr-step-3', medal: '🥉 3º' },
    ];

    for (const spot of visualOrder) {
      const racer = racers[spot.lane];
      if (!racer) continue;
      const col = el(podiumStage, 'div', 'pr-podium-col ' + spot.cls);
      const cv = el(col, 'canvas', 'pr-podium-canvas');
      cv.width = 80;
      cv.height = 80;
      drawLook(cv, { species: racer.species, action: spot.rank === 1 ? 'happy' : 'idle', frame: 1, theme }, racer.look);
      el(col, 'strong', 'pr-podium-name', racer.id === localId() ? `${racer.name} (Você)` : racer.name);
      const block = el(col, 'div', 'pr-podium-block');
      el(block, 'span', 'pr-podium-medal', spot.medal);
    }

    const fourthRacer = racers[order[3]];
    if (fourthRacer) {
      fourthLine.textContent = `4º lugar: ${fourthRacer.name} (${species[fourthRacer.species] || fourthRacer.species}) — valeu o esforço!`;
      fourthLine.hidden = false;
    } else {
      fourthLine.hidden = true;
    }

    replayBtn.hidden = !canControlLobby();
  }

  function broadcastState(force = false) {
    if (destroyed || soloMode || !isHost() || peerCount() <= 1 || !sim) return;
    if (!force && sim.tick - lastBroadcastTick < 2 && sim.eventLane < 0 && !sim.done) return;
    lastBroadcastTick = sim.tick;
    const packet = {
      op: 'state',
      raceId,
      tick: sim.tick,
      progress: sim.progress.slice(0, 4),
      finishOrder: sim.finishOrder.slice(0, 4),
      eventLane: sim.eventLane,
      eventKind: sim.eventKind,
    };
    if (validPetRacePacket(packet)) ctx.send?.(packet);
  }

  function recordEventVisual(lane, kind) {
    if (lane < 0 || !EVENT_META[kind]) return;
    const now = performance.now();
    const meta = EVENT_META[kind];
    const racer = racers[lane];
    activeFloats.push({ lane, icon: meta.icon, until: now + 1300 });
    if (activeFloats.length > 8) activeFloats.shift();
    if (kind === 'banana' || kind === 'soneca') visualStunUntil[lane] = now + 550;
    if (kind === 'vento' || kind === 'turbo' || kind === 'atalho') visualBoostUntil[lane] = now + 750;
    setTicker(`${meta.icon} ${racer?.name || `Raia ${lane + 1}`} ${meta.line}`);
  }

  function renderRaceFrame(now) {
    if (destroyed || phase !== 'race') return;
    rafId = requestAnimationFrame(renderRaceFrame);
    if (!dialog.open || document.hidden || !raceCtx || !sim) return;

    const track = currentTrackObj();
    const theme = getTheme();
    const inCountdown = now < countdownUntil;
    if (!inCountdown) scrollTick += 0.45;

    // Atualiza barra de torcida deslizante
    const dt = lastCheerFrameAt ? Math.min(80, now - lastCheerFrameAt) : 16;
    lastCheerFrameAt = now;
    const cheerReady = !inCountdown && now >= cheerReadyAt && !sim.finishOrder.includes(myLaneIndex());

    if (cheerReady) {
      cheerBarPos += cheerDir * (dt * 0.00145);
      if (cheerBarPos >= 1) { cheerBarPos = 1; cheerDir = -1; }
      if (cheerBarPos <= 0) { cheerBarPos = 0; cheerDir = 1; }
      cheerNeedle.style.left = (cheerBarPos * 100).toFixed(1) + '%';
    }

    cheerBtn.disabled = !cheerReady;
    cheerBox.dataset.ready = String(cheerReady);
    if (now >= lastCheerFeedbackUntil) {
      if (inCountdown) {
        cheerStatus.textContent = 'Prepare-se para a largada…';
      } else if (sim.finishOrder.includes(myLaneIndex())) {
        cheerStatus.textContent = 'Seu mascote cruzou a linha de chegada!';
      } else if (cheerReady) {
        cheerStatus.textContent = 'Acerte a zona verde para +3 de turbo!';
      } else {
        const secs = Math.max(0.1, (cheerReadyAt - now) / 1000).toFixed(1);
        cheerStatus.textContent = `Recarregando fôlego da torcida (${secs}s)…`;
      }
    }

    // Interpola suavemente o progresso desenhado para 60 fps fluidos
    for (let i = 0; i < 4; i++) {
      const target = sim.progress[i] ?? 0;
      displayProgress[i] += (target - displayProgress[i]) * 0.32;
      if (Math.abs(target - displayProgress[i]) < 0.8) displayProgress[i] = target;
    }

    raceCtx.imageSmoothingEnabled = false;
    drawTrackBackdrop(raceCtx, track, scrollTick, theme);

    // Calcula ranking atual ao vivo
    const liveRanks = [0, 1, 2, 3].sort((a, b) => {
      const fa = sim.finishOrder.indexOf(a);
      const fb = sim.finishOrder.indexOf(b);
      if (fa !== -1 || fb !== -1) {
        if (fa === -1) return 1;
        if (fb === -1) return -1;
        return fa - fb;
      }
      return (sim.progress[b] - sim.progress[a]) || (a - b);
    });

    const myLane = myLaneIndex();
    const animStep = Math.floor(now / 130) % 4;
    activeFloats = activeFloats.filter(f => f.until > now);

    for (let i = 0; i < 4; i++) {
      const racer = racers[i];
      if (!racer) continue;
      const laneTop = SKY_H + 4 + i * LANE_H;
      const prog = Math.max(0, Math.min(1000, displayProgress[i]));
      const xCenter = START_X + (prog / 1000) * (FINISH_X - START_X - 8);
      const finished = sim.finishOrder.includes(i);
      const stunned = (sim.stuns?.[i] ?? 0) > 0 || visualStunUntil[i] > now;
      const boosted = (sim.boosts?.[i] ?? 0) > 0 || (sim.surges?.[i] ?? 0) > 0 || activeCheers[i] > now || visualBoostUntil[i] > now;

      // Crachá da raia à esquerda
      raceCtx.fillStyle = i === myLane ? '#f5c84c' : '#080b14';
      raceCtx.fillRect(6, laneTop + 14, 38, 34);
      raceCtx.fillStyle = i === myLane ? '#261e06' : '#18203c';
      raceCtx.fillRect(8, laneTop + 16, 34, 30);
      raceCtx.fillStyle = i === myLane ? '#f5c84c' : '#f7f9ff';
      raceCtx.font = 'bold 18px VT323, monospace';
      raceCtx.textAlign = 'center';
      raceCtx.fillText(`#${i + 1}`, 25, laneTop + 37);

      // Etiqueta com nome do corredor
      raceCtx.textAlign = 'left';
      raceCtx.font = '16px VT323, monospace';
      raceCtx.fillStyle = 'rgba(8, 11, 20, 0.72)';
      raceCtx.fillRect(66, laneTop + 4, 152, 16);
      raceCtx.fillStyle = i === myLane ? '#f5c84c' : '#f7f9ff';
      const label = i === myLane ? `★ ${racer.name}` : racer.name;
      raceCtx.fillText(label.slice(0, 18), 70, laneTop + 16);

      // Rastro de turbo / poeira pixelada
      if (!inCountdown && !finished && !stunned && !motion.matches) {
        if (boosted) {
          raceCtx.fillStyle = track.accent;
          raceCtx.fillRect(Math.round(xCenter - 36), laneTop + 26, 18, 4);
          raceCtx.fillStyle = '#f5c84c';
          raceCtx.fillRect(Math.round(xCenter - 44), laneTop + 36, 22, 4);
          raceCtx.fillRect(Math.round(xCenter - 30), laneTop + 46, 14, 3);
        } else if (animStep % 2 === 0) {
          raceCtx.fillStyle = 'rgba(247, 249, 255, 0.55)';
          raceCtx.fillRect(Math.round(xCenter - 26), laneTop + 48, 5, 5);
          raceCtx.fillRect(Math.round(xCenter - 33), laneTop + 45, 4, 4);
        }
      }

      // Sombra no chão
      raceCtx.fillStyle = 'rgba(8, 11, 20, 0.45)';
      raceCtx.fillRect(Math.round(xCenter - 16), laneTop + 52, 32, 6);

      // Pulo de corrida e estado de expressão
      const bounce = inCountdown || finished || stunned || motion.matches
        ? 0
        : Math.abs(Math.sin((now / 115) + i * 1.4)) * (boosted ? 8 : 5);
      const action = finished
        ? 'happy'
        : stunned
          ? 'sleeping'
          : boosted
            ? 'happy'
            : 'idle';

      const sprite = getCachedSprite(racer, action, animStep, theme);
      const drawSize = 56;
      const sx = Math.round(xCenter - drawSize / 2);
      const sy = Math.round(laneTop + 5 - bounce);
      raceCtx.drawImage(sprite, sx, sy, drawSize, drawSize);

      // Aro dourado de torcida ativa
      if (activeCheers[i] > now) {
        raceCtx.strokeStyle = '#f5c84c';
        raceCtx.lineWidth = 2;
        raceCtx.strokeRect(sx + 6, sy + 6, drawSize - 12, drawSize - 10);
      }

      // Ícones flutuantes de eventos da pista
      for (const fl of activeFloats) {
        if (fl.lane !== i) continue;
        const life = 1 - (fl.until - now) / 1300;
        const fy = Math.round(laneTop + 20 - life * 18);
        raceCtx.font = '22px sans-serif';
        raceCtx.textAlign = 'center';
        raceCtx.fillText(fl.icon, Math.round(xCenter + 18), fy);
      }

      // Placar de colocação na margem direita
      const rank = liveRanks.indexOf(i) + 1;
      raceCtx.fillStyle = finished ? '#3fa34d' : '#080b14';
      raceCtx.fillRect(CANVAS_W - 38, laneTop + 20, 32, 24);
      raceCtx.fillStyle = rank === 1 ? '#f5c84c' : '#f7f9ff';
      raceCtx.font = 'bold 18px VT323, monospace';
      raceCtx.textAlign = 'center';
      raceCtx.fillText(finished ? '🏁' : `${rank}º`, CANVAS_W - 22, laneTop + 37);
    }

    // Contagem regressiva 3..2..1..JÁ!
    if (inCountdown) {
      const remain = countdownUntil - now;
      const word = remain > 1000 ? '3' : remain > 500 ? '2' : remain > 120 ? '1' : 'JÁ!';
      raceCtx.fillStyle = 'rgba(8, 11, 20, 0.72)';
      raceCtx.fillRect(CANVAS_W / 2 - 76, CANVAS_H / 2 - 40, 152, 76);
      raceCtx.strokeStyle = '#f5c84c';
      raceCtx.lineWidth = 4;
      raceCtx.strokeRect(CANVAS_W / 2 - 76, CANVAS_H / 2 - 40, 152, 76);
      raceCtx.fillStyle = word === 'JÁ!' ? '#7af59b' : '#f5c84c';
      raceCtx.font = 'bold 42px "Press Start 2P", monospace';
      raceCtx.textAlign = 'center';
      raceCtx.fillText(word, CANVAS_W / 2, CANVAS_H / 2 + 14);
    }
  }

  function startSimulationLoop() {
    stopLoops();
    const runLocally = isHost() || soloMode || peerCount() <= 1;
    countdownUntil = performance.now() + 1500;
    cheerReadyAt = countdownUntil + 600;
    lastCheerFrameAt = 0;

    if (runLocally) {
      simTimer = setInterval(() => {
        if (destroyed || phase !== 'race' || !sim) return;
        if (performance.now() < countdownUntil) return;
        stepRaceSimulation(sim, rng);
        if (sim.eventLane >= 0 && sim.eventKind) {
          recordEventVisual(sim.eventLane, sim.eventKind);
        }
        broadcastState(false);
        if (sim.done) {
          broadcastState(true);
          showPodium();
        }
      }, 50);
    }

    rafId = requestAnimationFrame(renderRaceFrame);
  }

  function beginRace({ id, track, seed, list, localSolo = false }) {
    soloMode = localSolo;
    raceId = id;
    selectedTrack = TRACK_MAP.has(track) ? track : RACE_TRACKS[0].id;
    racers = list.map(r => ({ ...r, look: { ...r.look } }));
    sim = createRaceSimulation(seed, selectedTrack);
    rng = createRaceRng(seed);
    displayProgress = [0, 0, 0, 0];
    activeFloats = [];
    activeCheers = [0, 0, 0, 0];
    visualStunUntil = [0, 0, 0, 0];
    visualBoostUntil = [0, 0, 0, 0];
    cheerLimits.clear();
    lastBroadcastTick = -1;
    stopBtn.hidden = !(isHost() || soloMode || peerCount() <= 1);
    setTicker(`🏁 Largada em ${currentTrackObj().name}! Torça no momento verde!`);
    showPhase('race');
    startSimulationLoop();
  }

  function launchAsHost(asSolo = false) {
    if (destroyed) return;
    soloMode = asSolo || peerCount() <= 1;
    refreshLocalLineup();
    const id = randomHex32();
    const seed = randomUint32();
    if (!soloMode && isHost() && peerCount() > 1) {
      const packet = { op: 'start', raceId: id, track: selectedTrack, seed, racers };
      if (validPetRacePacket(packet)) ctx.send?.(packet);
    }
    beginRace({ id, track: selectedTrack, seed, list: racers, localSolo: soloMode });
  }

  function triggerCheer() {
    if (destroyed || phase !== 'race' || !sim) return;
    const now = performance.now();
    const lane = myLaneIndex();
    if (now < countdownUntil || now < cheerReadyAt || sim.finishOrder.includes(lane)) return;

    const power = cheerPowerForPosition(cheerBarPos);
    cheerReadyAt = now + 2800;
    lastCheerFeedbackUntil = now + 1350;
    activeCheers[lane] = now + 1100;

    const feedback = power === 3
      ? '⚡ TURBO MÁXIMO! (+3 na zona verde!)'
      : power === 2
        ? '🔥 Boa torcida! (+2 impulso!)'
        : '👏 Incentivo enviado! (+1)';
    cheerStatus.textContent = feedback;

    const myName = racers[lane]?.name || 'Você';
    setTicker(`📣 ${myName} recebeu torcida ${'+'.repeat(power)}!`);

    if (isHost() || soloMode || peerCount() <= 1) {
      applyRaceCheer(sim, lane, power);
    } else {
      const packet = { op: 'cheer', raceId, lane, power };
      if (validPetRacePacket(packet)) ctx.send?.(packet);
    }
  }

  function stopRace(broadcast = true) {
    stopLoops();
    if (broadcast && !soloMode && isHost() && raceId && peerCount() > 1) {
      const packet = { op: 'stop', raceId };
      if (validPetRacePacket(packet)) ctx.send?.(packet);
    }
    soloMode = false;
    sim = null;
    lobbySignature = '';
    showPhase('lobby');
    renderLobby();
  }

  function open() {
    if (destroyed) return;
    ctx.closeToolbar?.();
    callBtn.hidden = true;
    lobbySignature = '';
    if (!dialog.open) dialog.showModal();
    if (phase === 'lobby') {
      renderLobby();
      if (isHost() && peerCount() > 1) syncLobbyToRoom();
    } else if (phase === 'race' && !rafId) {
      rafId = requestAnimationFrame(renderRaceFrame);
    }
  }

  function sync(peerId) {
    if (destroyed) return;
    if (isHost() && !soloMode) {
      if (phase === 'race' && sim && raceId) {
        const startPacket = { op: 'start', raceId, track: selectedTrack, seed: sim.seed, racers };
        if (validPetRacePacket(startPacket)) ctx.send?.(startPacket, peerId);
        const statePacket = {
          op: 'state',
          raceId,
          tick: sim.tick,
          progress: sim.progress.slice(0, 4),
          finishOrder: sim.finishOrder.slice(0, 4),
          eventLane: -1,
          eventKind: '',
        };
        if (validPetRacePacket(statePacket)) ctx.send?.(statePacket, peerId);
      } else if (dialog.open) {
        syncLobbyToRoom(peerId);
      }
    } else {
      ctx.send?.({ op: 'hello' }, peerId);
    }
  }

  function receive(peer, payload) {
    if (destroyed || !peer?.id || !PEER_RE.test(peer.id)) return false;
    const client = ctx.getClient?.();
    if (client?.peers && client.peers.get(peer.id) !== peer) return false;
    if (!validPetRacePacket(payload)) return false;

    const ownerId = client?.roomOwnerPeerId;
    const fromHost = !isHost() && (!ownerId || ownerId === peer.id);

    if (payload.op === 'hello') {
      if (isHost() && !soloMode) sync(peer.id);
      return true;
    }

    if (payload.op === 'lobby') {
      if (!fromHost || phase === 'race') return false;
      soloMode = false;
      raceId = payload.raceId;
      selectedTrack = payload.track;
      racers = payload.racers.map(r => ({ ...r, look: { ...r.look } }));
      lobbySignature = '';
      showPhase('lobby');
      if (dialog.open) renderLobby();
      return true;
    }

    if (payload.op === 'start') {
      if (!fromHost) return false;
      beginRace({
        id: payload.raceId,
        track: payload.track,
        seed: payload.seed,
        list: payload.racers,
        localSolo: false,
      });
      if (!dialog.open) {
        callBtn.textContent = `🏇 Corrida em ${currentTrackObj().name}! Entrar`;
        callBtn.hidden = false;
        ctx.notify?.(`🏇 Corrida de Mascotes iniciada em ${currentTrackObj().name}!`);
      }
      return true;
    }

    if (payload.op === 'cheer') {
      if (!isHost() || soloMode || phase !== 'race' || !sim || payload.raceId !== raceId) return false;
      const now = performance.now();
      const prev = cheerLimits.get(peer.id) ?? -Infinity;
      if (now - prev < 1800) return false;
      const racer = racers[payload.lane];
      if (!racer || (racer.id !== peer.id && !racer.bot)) return false;
      cheerLimits.set(peer.id, now);
      activeCheers[payload.lane] = now + 1100;
      applyRaceCheer(sim, payload.lane, payload.power);
      setTicker(`📣 ${racer.name} ganhou turbo da torcida!`);
      return true;
    }

    if (payload.op === 'state') {
      if (!fromHost || phase !== 'race' || !sim || payload.raceId !== raceId) return false;
      if (payload.tick < sim.tick) return false;
      sim.tick = payload.tick;
      sim.progress = payload.progress.slice(0, 4);
      sim.finishOrder = payload.finishOrder.slice(0, 4);
      sim.eventLane = payload.eventLane;
      sim.eventKind = payload.eventKind;
      sim.done = sim.finishOrder.length === 4;
      if (payload.eventLane >= 0 && payload.eventKind) {
        recordEventVisual(payload.eventLane, payload.eventKind);
      }
      if (sim.done) showPodium();
      return true;
    }

    if (payload.op === 'stop') {
      if (!fromHost || payload.raceId !== raceId) return false;
      stopRace(false);
      ctx.notify?.('A corrida de mascotes foi encerrada pelo anfitrião.');
      return true;
    }

    return false;
  }

  function refresh() {
    if (destroyed) return;
    if (phase === 'lobby' && dialog.open) {
      lobbySignature = '';
      renderLobby();
    }
  }

  openBtn.addEventListener('click', () => open(), { signal });
  callBtn.addEventListener('click', () => open(), { signal });
  closeBtn.addEventListener('click', () => dialog.close(), { signal });
  doneCloseBtn.addEventListener('click', () => dialog.close(), { signal });
  startBtn.addEventListener('click', () => launchAsHost(soloMode), { signal });
  soloBtn.addEventListener('click', () => {
    soloMode = true;
    launchAsHost(true);
  }, { signal });
  shuffleBtn.addEventListener('click', () => {
    botOffset = (botOffset + 1) % BOT_RACERS.length;
    lobbySignature = '';
    syncLobbyToRoom();
    renderLobby();
  }, { signal });
  cheerBtn.addEventListener('click', () => triggerCheer(), { signal });
  stopBtn.addEventListener('click', () => stopRace(true), { signal });
  replayBtn.addEventListener('click', () => {
    stopLoops();
    sim = null;
    lobbySignature = '';
    showPhase('lobby');
    renderLobby();
    if (isHost() && !soloMode && peerCount() > 1) syncLobbyToRoom();
  }, { signal });

  dialog.addEventListener('keydown', e => {
    e.stopPropagation();
    if (e.key === 'Escape') {
      dialog.close();
      return;
    }
    if ((e.code === 'Space' || e.key === ' ') && phase === 'race') {
      e.preventDefault();
      triggerCheer();
    }
  }, { signal });

  dialog.addEventListener('close', () => {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    if (phase === 'race' && !soloMode && !isHost()) {
      callBtn.textContent = `🏇 Voltar à Corrida (${currentTrackObj().name})`;
      callBtn.hidden = false;
    }
  }, { signal });

  dialog.addEventListener('click', e => {
    if (e.target === dialog) dialog.close();
  }, { signal });

  window.addEventListener('kami-room-pets-change', () => {
    if (!destroyed && phase === 'lobby' && dialog.open) {
      lobbySignature = '';
      renderLobby();
    }
  }, { signal });

  showPhase('lobby');

  return {
    open,
    sync,
    receive,
    refresh,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      abort.abort();
      stopLoops();
      spriteCache.clear();
      cheerLimits.clear();
      if (dialog.open) dialog.close();
      dialog.remove();
      openBtn.remove();
      callBtn.remove();
    },
  };
}
