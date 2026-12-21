// Vive somente no dono da sala. A tela do palco recebe a projeção de getState().
import {
  KAMIBOX_VERSION, MAX_PLAYERS, MAX_AUDIENCE, REACTION_MS, randomId,
  kamiBoxProof, kamiBoxPrivate, kamiBoxCommand, validKamiBoxPacket,
  validKamiBoxPrompt, validKamiBoxOptions, validKamiBoxScore, validKamiBoxAnswer, validKamiBoxFinish,
} from './kamibox-protocol.js?v=171';

const validPeer = peer => typeof peer === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(peer);
const challengeMs = 15000;

export function createKamiBoxHost({ send, onChange, onReaction, now = () => performance.now() }) {
  let finish = null, speaker = null;
  const members = new Map(), byPeer = new Map(), challenges = new Map();
  let session = null, seq = 0, turn = 0, phase = 'closed', round = 0, options = [], kamiRole = null;
  const players = () => [...members.values()].filter(m => m.role === 'player');
  const project = m => ({
    id: m.id, name: m.name, avatarId: m.avatarId, online: !!m.peer, score: m.score,
    ready: phase === 'vote' ? m.vote !== null : m.answer !== null,
  });

  function getState() {
    const totals = phase === 'scoreboard' ? options.map(() => 0) : [];
    let votes = 0, audience = 0;
    for (const m of members.values()) {
      if (m.role === 'audience' && m.peer) audience++;
      if (m.vote !== null) {
        votes++;
        if (totals.length) totals[m.vote]++;
      }
    }
    return { session, phase, round, players: players().map(project), audience,
      kamiRole, options: [...options], votes, totals, ...(speaker ? {speaker}:{}), ...(finish ? {finish:structuredClone(finish)} : {}) };
  }

  function emit(op, fields, peerId) {
    const p = { v: KAMIBOX_VERSION, session, op, seq: ++seq, ...fields };
    if ((kamiBoxPrivate(p) && !validPeer(peerId)) || !validKamiBoxPacket(p)) return false;
    return send(p, peerId) !== false;
  }
  function publish(peerId) {
    const result = emit(phase === 'scoreboard' ? 'scoreboard' : 'phase',
      { ...getState(), sync: peerId !== undefined }, peerId);
    if (peerId === undefined) onChange?.(getState());
    return result;
  }
  function sync(peerId) {
    return phase !== 'closed' && validPeer(peerId) && publish(peerId);
  }
  function role(m) {
    return emit('role', { round, id: m.id, role: m.role, grant: m.grant, vote: m.vote }, m.peer);
  }
  function prompt(m) {
    if (phase === 'prompt' && m.role === 'player' && m.peer) {
      emit('prompt_private', { round, id: m.id, prompt: structuredClone(m.prompt), answer: m.answer }, m.peer);
    }
  }
  function bind(m, peer) {
    if (m.peer && m.peer !== peer) {
      byPeer.delete(m.peer);
      challenges.delete(m.peer);
      emit('role', { round, id: m.id, role: null, grant: null, vote: null }, m.peer);
    }
    m.peer = peer;
    m.grant = randomId();
    m.seq = 0;
    byPeer.set(peer, m);
  }
  function disconnect(peer) {
    challenges.delete(peer);
    const m = byPeer.get(peer);
    if (!m) return false;
    byPeer.delete(peer);
    m.peer = m.grant = null;
    publish();
    return true;
  }

  function join(peer, p) {
    if (byPeer.has(peer) || members.size >= MAX_PLAYERS + MAX_AUDIENCE ||
        [...members.values()].some(m => m.request === p.request)) return false;
    const seat = phase === 'lobby' && players().length < MAX_PLAYERS;
    if (!seat && members.size - players().length >= MAX_AUDIENCE) return false;
    const m = {
      id: randomId(), request: p.request, name: p.name, avatarId: p.avatarId,
      role: seat ? 'player' : 'audience', token: randomId() + randomId(),
      score: 0, vote: null, answer: null, prompt: null, reactionAt: -Infinity,
    };
    if (!emit('reconnect_token', { request: p.request, id: m.id, token: m.token }, peer)) return false;
    challenges.delete(peer);
    members.set(m.id, m);
    bind(m, peer);
    publish();
    role(m);
    return true;
  }

  function resume(peer, p) {
    const m = members.get(p.id);
    if (!m || (byPeer.has(peer) && byPeer.get(peer) !== m)) return false;
    const time = now();
    if (!p.proof) {
      for (const [key, entry] of challenges) if (time >= entry.expires) challenges.delete(key);
      if (!challenges.has(peer) && challenges.size >= MAX_PLAYERS + MAX_AUDIENCE) return false;
      const challenge = randomId();
      challenges.set(peer, { id: m.id, request: p.request, challenge, expires: time + challengeMs });
      return emit('reconnect_token', { id: m.id, request: p.request, challenge }, peer);
    }
    const entry = challenges.get(peer);
    challenges.delete(peer);
    if (!entry || entry.id !== m.id || entry.request !== p.request || time >= entry.expires ||
        kamiBoxProof(session, m.id, p.request, entry.challenge, m.token) !== p.proof) return false;
    const wasOnline = !!m.peer;
    if (!wasOnline && m.role === 'audience') {
      if (phase === 'lobby' && players().length < MAX_PLAYERS) m.role = 'player';
      else if (getState().audience >= MAX_AUDIENCE) return false;
    }
    bind(m, peer);
    // Um simples desbloqueio não deve gerar um broadcast para todos.
    if (wasOnline) emit(phase === 'scoreboard' ? 'scoreboard' : 'phase', { ...getState(), sync: false }, peer);
    else publish();
    role(m);
    prompt(m);
    return true;
  }

  function receive(peer, p) {
    if (phase === 'closed' || !validPeer(peer) || p?.session !== session ||
        !kamiBoxCommand(p) || !validKamiBoxPacket(p)) return false;
    if (p.op === 'join') return p.id ? resume(peer, p) : join(peer, p);
    const m = byPeer.get(peer);
    if (!m || p.grant !== m.grant || p.seq <= m.seq || p.round !== round) return false;
    m.seq = p.seq;
    switch (p.op) {
      case 'submit':
        if (phase !== 'prompt' || m.role !== 'player' || m.answer !== null ||
            m.prompt.kind !== p.kind || !validKamiBoxAnswer(p.kind, p.value, m.prompt)) return false;
        m.answer = p.value;
        prompt(m);
        publish();
        return true;
      case 'vote':
        if (m.id===speaker || phase !== 'vote' || m.vote !== null || p.index >= options.length) return false;
        m.vote = p.index;
        role(m);
        publish();
        return true;
      case 'audience_react': {
        const time = now();
        if (m.role !== 'audience' && !(phase==='prompt' && m.prompt?.kind==='wait')) return false;
        if(p.reaction==='question' && (!speaker || m.id===speaker || phase!=='prompt'))return false;
        if (time - m.reactionAt < REACTION_MS) return false;
        m.reactionAt = time;
        onReaction?.(p.reaction,m.id);
        return true;
      }
      default:
        return false;
    }
  }

  function open() {
    if (phase !== 'closed') return false;
    session = randomId();
    turn = seq = 0;
    phase = 'lobby';
    publish();
    return true;
  }
  function close() {
    if (phase === 'closed') return false;
    members.clear();
    byPeer.clear();
    challenges.clear();
    speaker = null;
    phase = 'closed';
    finish = null;
    round = 0;
    options = [];
    kamiRole = null;
    publish();
    return true;
  }

  function start(makePrompt, duo = 'judge') {
    const active = players().filter(m => m.peer);
    if (!['lobby', 'scoreboard'].includes(phase) || active.length < 2 ||
        !['judge', 'bluffer'].includes(duo) || turn >= 65535) return false;
    // Validar o conjunto antes de mudar a fase ou entregar a primeira carta.
    const prompts = active.map((m, i) => typeof makePrompt === 'function' ? makePrompt(project(m), i) : makePrompt);
    if (!prompts.every(validKamiBoxPrompt)) return false;
    phase = 'prompt';
    finish = null;
    round = ++turn;
    options = [];
    kamiRole = active.length === 2 ? duo : null;
    for (const m of members.values()) {
      if (!m.peer) m.role = 'audience';
      m.vote = m.answer = m.prompt = null;
    }
    active.forEach((m, i) => { m.prompt = structuredClone(prompts[i]); });
    publish();
    active.forEach(prompt);
    return true;
  }

  // Uma nova mão invalida comandos da anterior. Jogadores desconectados
  // durante o bloco continuam donos das suas vagas até o retorno ao lobby.
  function nextHand(makePrompt, scores, duo = 'judge', presenter = null) {
    if(presenter!==null && members.get(presenter)?.role!=='player')return false;
    if (!['prompt','vote'].includes(phase) || turn>=65535 || !['judge','bluffer'].includes(duo)) return false;
    const list=players();
    const hands=list.map((m,i)=>makePrompt(project(m),i));
    if (!hands.every(validKamiBoxPrompt) || !list.every(m=>validKamiBoxScore(scores[m.id]))) return false;
    for(const m of members.values()) m.vote=m.answer=m.prompt=null;
    speaker=presenter;
    phase='prompt';round=++turn;options=[];
    kamiRole=list.length===2 ? duo : null;
    list.forEach((m,i)=>{m.prompt=structuredClone(hands[i]);m.score=scores[m.id];});
    publish();list.forEach(prompt);
    return true;
  }
  function retry(id, hand, expectedRound) {
    const m=members.get(id);
    if(phase!=='prompt'||expectedRound!==round||m?.role!=='player'||!validKamiBoxPrompt(hand))return false;
    m.prompt=structuredClone(hand);
    m.answer=null;
    prompt(m);publish();return true;
  }
  function voting(choices) {
    if (phase !== 'prompt' || !validKamiBoxOptions(choices)) return false;
    phase = 'vote';
    options = [...choices];
    publish();
    return true;
  }
  function scoreboard(scores = {}, result = null) {
    if (result!==null && !validKamiBoxFinish(result,players().map(project))) return false;
    if (!['prompt', 'vote'].includes(phase) || !scores ||
        Object.getPrototypeOf(scores) !== Object.prototype) return false;
    const entries = Object.entries(scores);
    if (!entries.every(([key, score]) => members.get(key)?.role === 'player' && validKamiBoxScore(score))) return false;
    for (const [key, score] of entries) members.get(key).score = score;
    speaker = null;
    finish = result && structuredClone(result);
    phase = 'scoreboard';
    publish();
    return true;
  }
  function lobby() {
    if (phase === 'closed') return false;
    phase = 'lobby';
    speaker = null;
    finish = null;
    round = 0;
    options = [];
    kamiRole = null;
    for (const m of members.values()) {
      m.vote = m.answer = m.prompt = null;
      if (!m.peer) m.role = 'audience';
    }
    const promoted = [];
    for (const m of members.values()) {
      if (players().length >= MAX_PLAYERS) break;
      if (m.peer && m.role === 'audience') {
        m.role = 'player';
        promoted.push(m);
      }
    }
    publish();
    promoted.forEach(role);
    return true;
  }
  function speech(text, emotion = 'animada') {
    return phase !== 'closed' && emit('speech_cue', { text, emotion });
  }
  // Exclusivo da lógica local de apuração. Nunca incluir no objeto público.
  const getSubmissions = () => players().filter(m => m.answer !== null)
    .map(m => ({ id: m.id, kind: m.prompt.kind, answer: m.answer }));
  const ballots=()=>new Map([...members.values()].filter(m=>m.vote!==null).map(m=>[m.id,m.vote]));
  return { open, close, sync, receive, disconnect, start, nextHand, retry, ballots, voting, scoreboard, lobby, speech, getState, getSubmissions };
}
