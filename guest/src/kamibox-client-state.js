// Controle sem DOM. O adaptador injeta o canal ordenado, o dono da sala e
// armazenamento por aba. Cartas e respostas nunca são persistidas.
import { blake3Hex } from './blake3-lite.js?v=162';
import { hexSize } from './room-identity.js?v=162';
import {
  KAMIBOX_VERSION, REACTION_MS, randomId, kamiBoxCommand, kamiBoxProof,
  validKamiBoxPacket, validKamiBoxAnswer,
} from './kamibox-protocol.js?v=162';

const privateState = () => ({ role: null, id: null, prompt: null, answer: null, vote: null, memoryUntil: 0 });
const empty = () => ({
  session: null, phase: 'closed', round: 0, players: [], audience: 0, kamiRole: null,
  options: [], votes: 0, totals: [], finish: null, speaker: null, ...privateState(),
});

export function createKamiBoxClient({
  send, hostId, roomCode, storage, onChange, onSpeech, onFinish, now = () => performance.now(),
}) {
  const host = typeof hostId === 'function' ? hostId : () => hostId;
  const retired = new Set();
  let state = empty(), owner = null, last = 0, seq = 0, grant = null;
  let saved = null, pending = null, reactionAt = -Infinity, lastSession = null;
  let submitted = null, authenticated = false;
  const key = () => KAMIBOX_VERSION + ':' + blake3Hex(JSON.stringify([roomCode, owner]));

  function remember(ticket) {
    saved = ticket;
    try {
      if (ticket) storage?.setItem(key(), JSON.stringify(ticket));
      else storage?.removeItem(key());
    } catch { /* Navegação privada pode impedir gravação. A aba ainda pode voltar. */ }
  }
  function restore() {
    if (saved?.session === state.session && saved.owner === owner) return;
    saved = null;
    try {
      const ticket = JSON.parse(storage?.getItem(key()) || 'null');
      if (ticket?.session === state.session && ticket.owner === owner &&
          hexSize(ticket.id, 32) && hexSize(ticket.token, 64)) saved = ticket;
    } catch { /* Registro inválido nunca se torna autorização. */ }
  }
  const current = () => !!owner && owner === host() && state.phase !== 'closed';
  const getState = () => structuredClone(owner && owner !== host() ? empty() : state);
  // O recibo local só nasce de um submit nosso confirmado pelo canal do dono.
  // Vincular ao ticket evita transplantar o marcador entre salas e sessões.
  const receipt = (round, seq) => blake3Hex(JSON.stringify([
    'kamibox-v1-confirmed', key(), saved.session, saved.id, round, seq, saved.token,
  ]));
  function clearReceipt() {
    submitted = null;
    if (saved?.confirmed) {
      const {confirmed, ...ticket} = saved;
      remember(ticket);
    }
  }
  function changed() {
    const {finish, id, role, round, players} = state;
    if (finish && authenticated && current() && role === 'player' && grant && saved?.id === id) {
      const proof = saved.confirmed;
      const used = Array.isArray(saved.used) ? saved.used : [];
      const eligible = proof && Number.isSafeInteger(proof.round) && proof.round > 0 && proof.round <= round &&
        Number.isSafeInteger(proof.seq) && proof.seq > 0 && proof.seq < last &&
        proof.seal === receipt(proof.round,proof.seq) && !used.includes(finish.id) &&
        players.some(p => p.id === id && p.online) && finish.participants.includes(id);
      if (eligible) {
        // Consumir antes do callback, inclusive se o host repetir o pódio na retomada.
        remember({...saved, confirmed:null, used:[...used,finish.id]});
        onFinish?.(structuredClone(finish),id);
      } else clearReceipt();
    }
    onChange?.(getState());
  }
  function disconnect() {
    if (!owner) return false;
    owner = pending = grant = submitted = null;
    authenticated = false;
    state = empty();
    // Conservar o último seq da sessão, inclusive se o peer reaparecer com o mesmo ID.
    seq = 0;
    changed();
    return true;
  }
  function transmit(op, fields) {
    if (!current()) return false;
    const packet = { v: KAMIBOX_VERSION, session: state.session, op, ...fields };
    return validKamiBoxPacket(packet) && send(packet, owner) !== false;
  }
  function request(fields) {
    const nonce = randomId();
    pending = nonce;
    if (transmit('join', { request: nonce, ...fields })) return true;
    if (pending === nonce) pending = null;
    return false;
  }
  function resume() {
    return current() && !!saved && request({ id: saved.id });
  }
  function join(name, avatarId) {
    if (!current() || state.role) return false;
    return saved ? resume() : request({ name, avatarId });
  }
  function action(op, fields) {
    return !!grant && transmit(op, { grant, seq: ++seq, round: state.round, ...fields });
  }
  function submit(value) {
    const { prompt } = state;
    if (state.phase !== 'prompt' || state.role !== 'player' || !prompt || state.answer !== null ||
        !validKamiBoxAnswer(prompt.kind, value, prompt)) return false;
    const previous = submitted;
    submitted = {prompt, value};
    if (action('submit', { kind: prompt.kind, value })) return true;
    submitted = previous;
    return false;
  }
  function vote(index) {
    return state.phase === 'vote' && state.id !== state.speaker && state.vote === null && index < state.options.length &&
      action('vote', { index });
  }
  function react(reaction) {
    const time = now();
    const watching = state.role === 'player' && state.phase === 'prompt' && state.prompt?.kind === 'wait';
    if (reaction === 'question' && (state.phase !== 'prompt' || !state.speaker || state.speaker === state.id)) return false;
    if (!(state.role === 'audience' || watching) ||
        time - reactionAt < REACTION_MS ||
        !action('audience_react', { reaction })) return false;
    reactionAt = time;
    return true;
  }

  function publicView(p) {
    const fresh = state.session !== p.session;
    if (fresh) {
      if (state.session) retired.add(state.session);
      state = empty();
      authenticated = false;
      pending = grant = submitted = null;
      seq = 0;
      reactionAt = -Infinity;
    }
    if (p.round !== state.round || p.phase !== state.phase) {
      state.prompt = state.answer = state.vote = null;
      state.memoryUntil = 0;
      submitted = null;
    }
    const { session, phase, round, players, audience, kamiRole, options, votes, totals, finish = null } = p;
    Object.assign(state, structuredClone({ session, phase, round, players, audience, kamiRole, options, votes, totals, finish }));
    state.speaker = p.speaker ?? null;
    if (phase === 'closed') {
      retired.add(session);
      pending = grant = null;
      Object.assign(state, privateState());
      remember(null);
    } else if (fresh || p.sync) {
      restore();
      if (phase === 'lobby') clearReceipt();
      resume();
    } else if (phase === 'lobby') clearReceipt();
    changed();
    return true;
  }

  function receive(peer, p) {
    if (!peer || peer !== host() || kamiBoxCommand(p) || !validKamiBoxPacket(p) || retired.has(p.session)) return false;
    if (owner !== peer) disconnect();
    const view = p.op === 'phase' || p.op === 'scoreboard';
    if (lastSession === p.session && p.seq <= last) return false;
    if (state.session !== p.session && (!view || p.phase === 'closed')) return false;
    owner = peer;
    lastSession = p.session;
    last = p.seq;
    if (view) return publicView(p);
    if (p.op === 'speech_cue') {
      onSpeech?.({ text: p.text, emotion: p.emotion });
      return true;
    }
    if (p.op === 'reconnect_token') {
      if (pending !== p.request) return false;
      pending = null;
      if (p.challenge) {
        if (p.id !== saved?.id) return false;
        const proof = kamiBoxProof(state.session, p.id, p.request, p.challenge, saved.token);
        authenticated = transmit('join', { request: p.request, id: p.id, proof });
        return authenticated;
      }
      if (saved) return false;
      remember({ owner, session: state.session, id: p.id, token: p.token });
      authenticated = true;
      return true;
    }
    if (!authenticated || p.id !== saved?.id || p.round !== state.round) return false;
    if (p.op === 'role') {
      if ((p.role === 'player' && !state.players.some(m => m.id === p.id)) ||
          (p.vote !== null && (p.id === state.speaker || !['vote', 'scoreboard'].includes(state.phase) ||
            p.vote >= state.options.length))) return false;
      if (grant !== p.grant) seq = 0;
      grant = p.grant;
      if (p.role !== 'player') clearReceipt();
      if (!p.role) {
        authenticated = false;
        remember(null);
      }
      if (state.role !== p.role) Object.assign(state, privateState());
      if (p.role) Object.assign(state, { id: p.id, role: p.role, vote: p.vote });
    } else if (p.op === 'prompt_private' && state.phase === 'prompt' && state.role === 'player') {
      if (p.answer !== null && submitted?.value === p.answer &&
          JSON.stringify(submitted.prompt) === JSON.stringify(p.prompt)) {
        remember({...saved, confirmed:{round:p.round, seq:p.seq, seal:receipt(p.round,p.seq)}});
      }
      submitted = null;
      state.prompt = structuredClone(p.prompt);
      state.answer = p.answer;
      if (p.prompt.kind === 'sequence' && p.answer === null) {
        // O prazo atravessa bloqueio e recarga. A sequência nunca entra no storage.
        if (saved.memory?.round !== p.round || !Number.isSafeInteger(saved.memory.until)) {
          remember({...saved, memory:{round:p.round, until:Date.now()+3000}});
        }
        state.memoryUntil = saved.memory.until;
      } else state.memoryUntil = 0;
    } else return false;
    changed();
    return true;
  }

  return { receive, disconnect, join, resume, submit, vote, react, getState };
}
