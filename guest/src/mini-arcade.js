// Mini-Arcade 16-bit P2P Instantâneo (PC × Celular a 60 FPS) + IA da Kami.
// Xadrez, Damas, Ligue 4, Pong 60 FPS e Jogo da Velha em modal responsivo 16-bit.
// Zero rAF ou timers ativos com o diálogo fechado. Apenas DOM seguro (createElement/textContent).

export const ARCADE_GAMES = Object.freeze(['chess', 'checkers', 'connect4', 'pong', 'ttt']);
export const ARCADE_DIFFICULTIES = Object.freeze(['casual', 'esperto', 'mestre']);

const TURN_GAMES = Object.freeze(['chess', 'checkers', 'connect4', 'ttt']);
const PROMO_VALUES = Object.freeze(['', 'q', 'r', 'b', 'n']);
const MATCH_ID_RE = /^[0-9a-f]{32}$/;

export const ARCADE_GAME_META = Object.freeze([
  Object.freeze({ id: 'chess', catalogMode: 'xadrez', icon: '♟', label: 'Xadrez', short: '♟ Xadrez' }),
  Object.freeze({ id: 'checkers', catalogMode: 'damas', icon: '⛀', label: 'Damas', short: '⛀ Damas' }),
  Object.freeze({ id: 'connect4', catalogMode: 'ligue4', icon: '🔴', label: 'Ligue 4', short: '🔴 Ligue 4' }),
  Object.freeze({ id: 'pong', catalogMode: 'pong-arcade', icon: '🏓', label: 'Pong 60 FPS', short: '🏓 Pong 60 FPS' }),
  Object.freeze({ id: 'ttt', catalogMode: 'velha-arcade', icon: '❌', label: 'Velha', short: '❌ Velha' }),
]);

const CATALOG_TO_GAME = Object.freeze({
  xadrez: 'chess',
  chess: 'chess',
  damas: 'checkers',
  checkers: 'checkers',
  ligue4: 'connect4',
  connect4: 'connect4',
  'pong-arcade': 'pong',
  pong: 'pong',
  'velha-arcade': 'ttt',
  ttt: 'ttt',
});

const KAMI_LINES = Object.freeze({
  start: [
    'Bora jogar! Quero ver sua estratégia!',
    'Tabuleiro pronto! Pode mandar o primeiro lance!',
    'Modo 16-bit ligado! Prometo jogar limpo… quase sempre!',
  ],
  move: [
    'Hmm… jogada interessante! Minha vez!',
    'Opa, boa! Deixa eu pensar aqui…',
    'Ui, quase não vi essa! Segura o troco!',
    'Gostei do estilo! Vamos ver como você responde a essa!',
  ],
  check: [
    'Xeque! Olha esse rei aí!',
    'Cuidado com a coroa! Xeque!',
  ],
  playerWin: [
    'Mandou MUITO bem! Você venceu essa!',
    'Aí sim! Fui superada, bora revanche?',
    'Vitória limpa! Toma seus créditos de respeito!',
  ],
  kamiWin: [
    'Haha! Essa ficou pra Kami! Quer revanche?',
    'Vitória da casa! Mas foi por pouco, hein?',
    'Xeque-mate no estilo 16-bit! Tenta de novo!',
  ],
  draw: [
    'Empate técnico! Ninguém arredou o pé!',
    'Equilíbrio total! Desempata na revanche!',
  ],
  p2pWait: [
    'Convite enviado para a sala! Só esperar seu amigo aceitar ou jogar!',
    'Duelo P2P pronto entre PC e Celular!',
  ],
});

function pickLine(bucket) {
  const list = KAMI_LINES[bucket] || KAMI_LINES.move;
  return list[Math.floor(Math.random() * list.length)];
}

function isPlainObject(v) {
  return Boolean(v) && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype;
}

function exactKeys(obj, keys) {
  if (!isPlainObject(obj)) return false;
  const actual = Object.keys(obj);
  return actual.length === keys.length && keys.every((k) => Object.hasOwn(obj, k));
}

function intRange(v, min, max) {
  return Number.isInteger(v) && v >= min && v <= max;
}

function freshMatchId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().replaceAll('-', '');
  }
  let out = '';
  for (let i = 0; i < 32; i++) out += Math.floor(Math.random() * 16).toString(16);
  return out;
}

function cleanName(raw, fallback = 'Amigo') {
  const s = String(raw || '')
    .replace(/[\u0000-\u001f\u007f-\u009f<>\p{Cs}\u202a-\u202e\u2066-\u2069]/gu, '')
    .trim();
  return [...s].slice(0, 22).join('') || fallback;
}

export function resolveArcadeGameId(raw) {
  if (typeof raw !== 'string') return 'chess';
  return CATALOG_TO_GAME[raw] || 'chess';
}

// ---------- Validação estrita do protocolo "miniarcade" (espelho de social_wire.rs) ----------

export function validMiniArcadePacket(p) {
  if (!isPlainObject(p) || typeof p.op !== 'string') return false;
  if (typeof p.matchId !== 'string' || !MATCH_ID_RE.test(p.matchId)) return false;

  switch (p.op) {
    case 'start':
      return (
        exactKeys(p, ['op', 'matchId', 'game', 'hostSide']) &&
        ARCADE_GAMES.includes(p.game) &&
        intRange(p.hostSide, 0, 1)
      );
    case 'move':
      return (
        exactKeys(p, ['op', 'matchId', 'game', 'seq', 'from', 'to', 'extra']) &&
        TURN_GAMES.includes(p.game) &&
        intRange(p.seq, 1, 10000) &&
        intRange(p.from, -1, 63) &&
        intRange(p.to, 0, 63) &&
        typeof p.extra === 'string' &&
        PROMO_VALUES.includes(p.extra)
      );
    case 'pong-input':
      return exactKeys(p, ['op', 'matchId', 'y']) && intRange(p.y, 0, 1000);
    case 'pong-state':
      return (
        exactKeys(p, ['op', 'matchId', 'seq', 'bx', 'by', 'vx', 'vy', 'p1', 'p2', 's1', 's2', 'winner']) &&
        intRange(p.seq, 0, 1000000) &&
        intRange(p.bx, 0, 1000) &&
        intRange(p.by, 0, 1000) &&
        intRange(p.vx, -2000, 2000) &&
        intRange(p.vy, -2000, 2000) &&
        intRange(p.p1, 0, 1000) &&
        intRange(p.p2, 0, 1000) &&
        intRange(p.s1, 0, 21) &&
        intRange(p.s2, 0, 21) &&
        intRange(p.winner, 0, 2)
      );
    case 'rematch':
      return (
        exactKeys(p, ['op', 'matchId', 'game', 'swap']) &&
        ARCADE_GAMES.includes(p.game) &&
        typeof p.swap === 'boolean'
      );
    case 'close':
      return exactKeys(p, ['op', 'matchId']);
    default:
      return false;
  }
}

// =========================================================================
// 1. ENGINE DE XADREZ 16-BIT COMPLETO + IA DA KAMI (ALPHA-BETA)
// =========================================================================

const CHESS_VAL = Object.freeze({ P: 100, N: 320, B: 330, R: 500, Q: 900, K: 20000 });

const PAWN_PST = Object.freeze([
   0,  0,  0,  0,  0,  0,  0,  0,
  50, 50, 50, 50, 50, 50, 50, 50,
  12, 12, 22, 32, 32, 22, 12, 12,
   6,  6, 12, 26, 26, 12,  6,  6,
   0,  0,  4, 22, 22,  4,  0,  0,
   4, -4, -8,  0,  0, -8, -4,  4,
   4, 10, 10,-18,-18, 10, 10,  4,
   0,  0,  0,  0,  0,  0,  0,  0,
]);

const KNIGHT_PST = Object.freeze([
  -45,-35,-25,-25,-25,-25,-35,-45,
  -35,-18,  0,  4,  4,  0,-18,-35,
  -25,  4, 12, 16, 16, 12,  4,-25,
  -25,  6, 16, 22, 22, 16,  6,-25,
  -25,  4, 16, 22, 22, 16,  4,-25,
  -25,  6, 12, 16, 16, 12,  6,-25,
  -35,-18,  0,  6,  6,  0,-18,-35,
  -45,-35,-25,-25,-25,-25,-35,-45,
]);

const BISHOP_PST = Object.freeze([
  -20,-10,-10,-10,-10,-10,-10,-20,
  -10,  4,  0,  0,  0,  0,  4,-10,
  -10,  6,  8, 10, 10,  8,  6,-10,
  -10,  4, 10, 14, 14, 10,  4,-10,
  -10,  6, 10, 14, 14, 10,  6,-10,
  -10, 10, 10, 10, 10, 10, 10,-10,
  -10,  6,  0,  0,  0,  0,  6,-10,
  -20,-10,-10,-10,-10,-10,-10,-20,
]);

const KING_PST = Object.freeze([
  -30,-40,-40,-50,-50,-40,-40,-30,
  -30,-40,-40,-50,-50,-40,-40,-30,
  -30,-40,-40,-50,-50,-40,-40,-30,
  -20,-30,-30,-40,-40,-30,-30,-20,
  -10,-20,-20,-20,-20,-20,-20,-10,
   10, 10,  0,  0,  0,  0, 10, 10,
   20, 22,  4,  0,  0,  4, 22, 20,
   20, 30, 12,  0,  0, 12, 30, 20,
]);

function initialChessState() {
  const b = new Array(64).fill(null);
  const back = ['R', 'N', 'B', 'Q', 'K', 'B', 'N', 'R'];
  for (let c = 0; c < 8; c++) {
    b[c] = 'b' + back[c];
    b[8 + c] = 'bP';
    b[48 + c] = 'wP';
    b[56 + c] = 'w' + back[c];
  }
  return {
    board: b,
    turn: 'w',
    castling: { wK: true, wQ: true, bK: true, bQ: true },
    ep: -1,
    halfmove: 0,
    fullmove: 1,
    status: 'playing',
    winner: null,
    lastMove: null,
    history: [],
  };
}

function chessAttacked(board, sq, byColor) {
  const r = sq >> 3;
  const c = sq & 7;
  // Pawns
  const pr = byColor === 'w' ? r + 1 : r - 1;
  if (pr >= 0 && pr < 8) {
    if (c > 0 && board[pr * 8 + c - 1] === byColor + 'P') return true;
    if (c < 7 && board[pr * 8 + c + 1] === byColor + 'P') return true;
  }
  // Knights
  const nD = [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]];
  for (const [dr, dc] of nD) {
    const nr = r + dr;
    const nc = c + dc;
    if (nr >= 0 && nr < 8 && nc >= 0 && nc < 8 && board[nr * 8 + nc] === byColor + 'N') return true;
  }
  // King
  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) {
      if (!dr && !dc) continue;
      const nr = r + dr;
      const nc = c + dc;
      if (nr >= 0 && nr < 8 && nc >= 0 && nc < 8 && board[nr * 8 + nc] === byColor + 'K') return true;
    }
  }
  // Orthogonal (R / Q)
  for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
    let nr = r + dr;
    let nc = c + dc;
    while (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
      const p = board[nr * 8 + nc];
      if (p) {
        if (p[0] === byColor && (p[1] === 'R' || p[1] === 'Q')) return true;
        break;
      }
      nr += dr;
      nc += dc;
    }
  }
  // Diagonal (B / Q)
  for (const [dr, dc] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) {
    let nr = r + dr;
    let nc = c + dc;
    while (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
      const p = board[nr * 8 + nc];
      if (p) {
        if (p[0] === byColor && (p[1] === 'B' || p[1] === 'Q')) return true;
        break;
      }
      nr += dr;
      nc += dc;
    }
  }
  return false;
}

function chessInCheck(board, color) {
  const kSq = board.indexOf(color + 'K');
  if (kSq < 0) return true;
  return chessAttacked(board, kSq, color === 'w' ? 'b' : 'w');
}

function chessPseudoMoves(state, color) {
  const { board, castling, ep } = state;
  const enemy = color === 'w' ? 'b' : 'w';
  const moves = [];

  for (let sq = 0; sq < 64; sq++) {
    const piece = board[sq];
    if (!piece || piece[0] !== color) continue;
    const type = piece[1];
    const r = sq >> 3;
    const c = sq & 7;

    if (type === 'P') {
      const dir = color === 'w' ? -1 : 1;
      const startRow = color === 'w' ? 6 : 1;
      const promoRow = color === 'w' ? 0 : 7;
      const nr = r + dir;
      if (nr >= 0 && nr < 8) {
        const fwd = nr * 8 + c;
        if (!board[fwd]) {
          moves.push({ from: sq, to: fwd, promo: nr === promoRow ? 'q' : '' });
          if (r === startRow) {
            const fwd2 = (r + dir * 2) * 8 + c;
            if (!board[fwd2]) moves.push({ from: sq, to: fwd2, doublePawn: true });
          }
        }
        for (const dc of [-1, 1]) {
          const nc = c + dc;
          if (nc < 0 || nc > 7) continue;
          const cap = nr * 8 + nc;
          if (board[cap] && board[cap][0] === enemy) {
            moves.push({ from: sq, to: cap, promo: nr === promoRow ? 'q' : '', capture: true });
          } else if (cap === ep) {
            moves.push({ from: sq, to: cap, enPassant: true, capture: true });
          }
        }
      }
    } else if (type === 'N') {
      for (const [dr, dc] of [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]]) {
        const nr = r + dr;
        const nc = c + dc;
        if (nr < 0 || nr > 7 || nc < 0 || nc > 7) continue;
        const to = nr * 8 + nc;
        if (!board[to] || board[to][0] === enemy) moves.push({ from: sq, to, capture: Boolean(board[to]) });
      }
    } else if (type === 'B' || type === 'R' || type === 'Q') {
      const dirs = [];
      if (type !== 'B') dirs.push([-1, 0], [1, 0], [0, -1], [0, 1]);
      if (type !== 'R') dirs.push([-1, -1], [-1, 1], [1, -1], [1, 1]);
      for (const [dr, dc] of dirs) {
        let nr = r + dr;
        let nc = c + dc;
        while (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
          const to = nr * 8 + nc;
          const target = board[to];
          if (!target) {
            moves.push({ from: sq, to });
          } else {
            if (target[0] === enemy) moves.push({ from: sq, to, capture: true });
            break;
          }
          nr += dr;
          nc += dc;
        }
      }
    } else if (type === 'K') {
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          if (!dr && !dc) continue;
          const nr = r + dr;
          const nc = c + dc;
          if (nr < 0 || nr > 7 || nc < 0 || nc > 7) continue;
          const to = nr * 8 + nc;
          if (!board[to] || board[to][0] === enemy) moves.push({ from: sq, to, capture: Boolean(board[to]) });
        }
      }
      // Roque curto e longo
      if (color === 'w' && sq === 60) {
        if (castling.wK && !board[61] && !board[62] && board[63] === 'wR' &&
            !chessAttacked(board, 60, 'b') && !chessAttacked(board, 61, 'b') && !chessAttacked(board, 62, 'b')) {
          moves.push({ from: 60, to: 62, castle: 'wK' });
        }
        if (castling.wQ && !board[59] && !board[58] && !board[57] && board[56] === 'wR' &&
            !chessAttacked(board, 60, 'b') && !chessAttacked(board, 59, 'b') && !chessAttacked(board, 58, 'b')) {
          moves.push({ from: 60, to: 58, castle: 'wQ' });
        }
      } else if (color === 'b' && sq === 4) {
        if (castling.bK && !board[5] && !board[6] && board[7] === 'bR' &&
            !chessAttacked(board, 4, 'w') && !chessAttacked(board, 5, 'w') && !chessAttacked(board, 6, 'w')) {
          moves.push({ from: 4, to: 6, castle: 'bK' });
        }
        if (castling.bQ && !board[3] && !board[2] && !board[1] && board[0] === 'bR' &&
            !chessAttacked(board, 4, 'w') && !chessAttacked(board, 3, 'w') && !chessAttacked(board, 2, 'w')) {
          moves.push({ from: 4, to: 2, castle: 'bQ' });
        }
      }
    }
  }
  return moves;
}

function chessApplyRaw(state, mv, promoOverride = '') {
  const board = state.board.slice();
  const castling = { ...state.castling };
  const piece = board[mv.from];
  const color = piece[0];
  const type = piece[1];
  const captured = board[mv.to];

  board[mv.from] = null;
  let placed = piece;
  if (mv.promo) {
    const pChar = ['q', 'r', 'b', 'n'].includes(promoOverride) ? promoOverride.toUpperCase() : 'Q';
    placed = color + pChar;
  }
  board[mv.to] = placed;

  if (mv.enPassant) {
    const capSq = (mv.from >> 3) * 8 + (mv.to & 7);
    board[capSq] = null;
  }
  if (mv.castle === 'wK') { board[63] = null; board[61] = 'wR'; }
  else if (mv.castle === 'wQ') { board[56] = null; board[59] = 'wR'; }
  else if (mv.castle === 'bK') { board[7] = null; board[5] = 'bR'; }
  else if (mv.castle === 'bQ') { board[0] = null; board[3] = 'bR'; }

  if (piece === 'wK') { castling.wK = false; castling.wQ = false; }
  if (piece === 'bK') { castling.bK = false; castling.bQ = false; }
  if (mv.from === 63 || mv.to === 63) castling.wK = false;
  if (mv.from === 56 || mv.to === 56) castling.wQ = false;
  if (mv.from === 7 || mv.to === 7) castling.bK = false;
  if (mv.from === 0 || mv.to === 0) castling.bQ = false;

  const ep = mv.doublePawn ? ((mv.from + mv.to) >> 1) : -1;
  const nextTurn = color === 'w' ? 'b' : 'w';
  const halfmove = (type === 'P' || captured || mv.enPassant) ? 0 : state.halfmove + 1;
  const fullmove = color === 'b' ? state.fullmove + 1 : state.fullmove;

  return {
    board,
    turn: nextTurn,
    castling,
    ep,
    halfmove,
    fullmove,
    status: 'playing',
    winner: null,
    lastMove: { from: mv.from, to: mv.to },
    history: state.history,
  };
}

function chessLegalMoves(state, color = state.turn) {
  const pseudo = chessPseudoMoves(state, color);
  const legal = [];
  for (const mv of pseudo) {
    const next = chessApplyRaw(state, mv);
    if (!chessInCheck(next.board, color)) legal.push(mv);
  }
  return legal;
}

function chessInsufficientMaterial(board) {
  const pieces = [];
  for (let i = 0; i < 64; i++) {
    const p = board[i];
    if (p && p[1] !== 'K') pieces.push(p[1]);
  }
  if (pieces.length === 0) return true;
  if (pieces.length === 1 && (pieces[0] === 'B' || pieces[0] === 'N')) return true;
  return false;
}

function chessEvaluate(state, perspectiveColor) {
  let score = 0;
  const b = state.board;
  for (let i = 0; i < 64; i++) {
    const p = b[i];
    if (!p) continue;
    const isW = p[0] === 'w';
    const t = p[1];
    const idx = isW ? i : ((7 - (i >> 3)) * 8 + (i & 7));
    let val = CHESS_VAL[t] || 0;
    if (t === 'P') val += PAWN_PST[idx];
    else if (t === 'N') val += KNIGHT_PST[idx];
    else if (t === 'B') val += BISHOP_PST[idx];
    else if (t === 'K') val += KING_PST[idx];
    score += isW ? val : -val;
  }
  return perspectiveColor === 'w' ? score : -score;
}

function chessOrderMoves(board, moves) {
  return moves.slice().sort((a, b) => {
    const sa = (board[a.to] ? (CHESS_VAL[board[a.to][1]] || 0) * 10 - (CHESS_VAL[board[a.from][1]] || 0) : 0) + (a.promo ? 800 : 0);
    const sb = (board[b.to] ? (CHESS_VAL[board[b.to][1]] || 0) * 10 - (CHESS_VAL[board[b.from][1]] || 0) : 0) + (b.promo ? 800 : 0);
    return sb - sa;
  });
}

function chessAlphaBeta(state, depth, alpha, beta, maximizing, aiColor) {
  const moves = chessLegalMoves(state, state.turn);
  if (moves.length === 0) {
    if (chessInCheck(state.board, state.turn)) {
      return state.turn === aiColor ? (-50000 - depth * 10) : (50000 + depth * 10);
    }
    return 0;
  }
  if (depth <= 0 || chessInsufficientMaterial(state.board)) {
    return chessEvaluate(state, aiColor);
  }
  const ordered = chessOrderMoves(state.board, moves);
  if (maximizing) {
    let best = -Infinity;
    for (const mv of ordered) {
      const next = chessApplyRaw(state, mv);
      const val = chessAlphaBeta(next, depth - 1, alpha, beta, false, aiColor);
      if (val > best) best = val;
      if (best > alpha) alpha = best;
      if (beta <= alpha) break;
    }
    return best;
  }
  let best = Infinity;
  for (const mv of ordered) {
    const next = chessApplyRaw(state, mv);
    const val = chessAlphaBeta(next, depth - 1, alpha, beta, true, aiColor);
    if (val < best) best = val;
    if (best < beta) beta = best;
    if (beta <= alpha) break;
  }
  return best;
}

export function createChessEngine() {
  let state = initialChessState();

  function refreshStatus() {
    const legal = chessLegalMoves(state, state.turn);
    const inChk = chessInCheck(state.board, state.turn);
    if (legal.length === 0) {
      if (inChk) {
        state.status = 'checkmate';
        state.winner = state.turn === 'w' ? 'b' : 'w';
      } else {
        state.status = 'stalemate';
        state.winner = 'draw';
      }
    } else if (state.halfmove >= 100 || chessInsufficientMaterial(state.board)) {
      state.status = 'draw';
      state.winner = 'draw';
    } else {
      state.status = inChk ? 'check' : 'playing';
      state.winner = null;
    }
  }

  return {
    getState() {
      return {
        ...state,
        board: state.board.slice(),
        castling: { ...state.castling },
      };
    },
    reset() {
      state = initialChessState();
      return this.getState();
    },
    legalMoves(fromSq = null) {
      if (state.winner) return [];
      const all = chessLegalMoves(state, state.turn);
      return fromSq === null ? all : all.filter((m) => m.from === fromSq);
    },
    isInCheck(color = state.turn) {
      return chessInCheck(state.board, color);
    },
    makeMove(from, to, promo = 'q') {
      if (state.winner) return null;
      const legal = chessLegalMoves(state, state.turn);
      const match = legal.find((m) => m.from === from && m.to === to);
      if (!match) return null;
      const next = chessApplyRaw(state, match, promo);
      next.history = [...state.history, { from, to, promo: match.promo ? promo : '' }];
      state = next;
      refreshStatus();
      return { move: match, state: this.getState() };
    },
    chooseAiMove(difficulty = 'esperto') {
      if (state.winner) return null;
      const legal = chessOrderMoves(state.board, chessLegalMoves(state, state.turn));
      if (!legal.length) return null;
      const aiColor = state.turn;
      const depth = difficulty === 'mestre' ? 3 : difficulty === 'esperto' ? 2 : 1;
      const scored = [];
      let alpha = -Infinity;
      for (const mv of legal) {
        const next = chessApplyRaw(state, mv);
        const val = chessAlphaBeta(next, depth - 1, -Infinity, Infinity, false, aiColor);
        const jitter = difficulty === 'casual' ? (Math.random() - 0.5) * 90 : (Math.random() - 0.5) * 6;
        scored.push({ mv, score: val + jitter });
        if (val > alpha) alpha = val;
      }
      scored.sort((a, b) => b.score - a.score);
      if (difficulty === 'casual' && scored.length > 1 && Math.random() < 0.35) {
        return scored[Math.min(2, scored.length - 1)].mv;
      }
      return scored[0].mv;
    },
  };
}

// =========================================================================
// 2. ENGINE DE DAMAS 16-BIT (CAPTURA OBRIGATÓRIA, CADEIA, DAMA LIVRE + IA)
// =========================================================================

function initialCheckersState() {
  const b = new Array(64).fill(null);
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      if ((r + c) % 2 === 0) continue;
      if (r < 3) b[r * 8 + c] = 'b';
      else if (r > 4) b[r * 8 + c] = 'r';
    }
  }
  return {
    board: b,
    turn: 'r', // 'r' (jogador 0, sobe) vs 'b' (jogador 1, desce)
    chainFrom: -1,
    status: 'playing',
    winner: null,
    lastMove: null,
  };
}

function checkersOwner(p) {
  if (!p) return null;
  return p === 'r' || p === 'R' ? 'r' : 'b';
}

function checkersCapturesFor(board, sq) {
  const p = board[sq];
  if (!p) return [];
  const side = checkersOwner(p);
  const enemy = side === 'r' ? 'b' : 'r';
  const isKing = p === 'R' || p === 'B';
  const r = sq >> 3;
  const c = sq & 7;
  const caps = [];
  const dirs = [[-1, -1], [-1, 1], [1, -1], [1, 1]];

  if (!isKing) {
    for (const [dr, dc] of dirs) {
      const mr = r + dr;
      const mc = c + dc;
      const lr = r + dr * 2;
      const lc = c + dc * 2;
      if (lr < 0 || lr > 7 || lc < 0 || lc > 7) continue;
      const mid = mr * 8 + mc;
      const land = lr * 8 + lc;
      if (checkersOwner(board[mid]) === enemy && !board[land]) {
        caps.push({ from: sq, to: land, captured: mid });
      }
    }
  } else {
    // Dama livre (Damas brasileiras): desliza diagonalmente, salta 1 inimigo e pousa em casa vazia além dele
    for (const [dr, dc] of dirs) {
      let nr = r + dr;
      let nc = c + dc;
      let enemySq = -1;
      while (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
        const idx = nr * 8 + nc;
        const cell = board[idx];
        if (!cell) {
          if (enemySq >= 0) caps.push({ from: sq, to: idx, captured: enemySq });
        } else if (checkersOwner(cell) === enemy && enemySq < 0) {
          enemySq = idx;
        } else {
          break;
        }
        nr += dr;
        nc += dc;
      }
    }
  }
  return caps;
}

function checkersSimpleMovesFor(board, sq) {
  const p = board[sq];
  if (!p) return [];
  const side = checkersOwner(p);
  const isKing = p === 'R' || p === 'B';
  const r = sq >> 3;
  const c = sq & 7;
  const out = [];

  if (!isKing) {
    const dr = side === 'r' ? -1 : 1;
    for (const dc of [-1, 1]) {
      const nr = r + dr;
      const nc = c + dc;
      if (nr >= 0 && nr < 8 && nc >= 0 && nc < 8 && !board[nr * 8 + nc]) {
        out.push({ from: sq, to: nr * 8 + nc, captured: -1 });
      }
    }
  } else {
    for (const [dr, dc] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) {
      let nr = r + dr;
      let nc = c + dc;
      while (nr >= 0 && nr < 8 && nc >= 0 && nc < 8 && !board[nr * 8 + nc]) {
        out.push({ from: sq, to: nr * 8 + nc, captured: -1 });
        nr += dr;
        nc += dc;
      }
    }
  }
  return out;
}

function checkersLegalMoves(state) {
  const { board, turn, chainFrom } = state;
  if (chainFrom >= 0) {
    return checkersCapturesFor(board, chainFrom);
  }
  const captures = [];
  for (let sq = 0; sq < 64; sq++) {
    if (checkersOwner(board[sq]) === turn) {
      captures.push(...checkersCapturesFor(board, sq));
    }
  }
  if (captures.length) return captures;
  const quiet = [];
  for (let sq = 0; sq < 64; sq++) {
    if (checkersOwner(board[sq]) === turn) {
      quiet.push(...checkersSimpleMovesFor(board, sq));
    }
  }
  return quiet;
}

function checkersApply(state, mv) {
  const board = state.board.slice();
  const piece = board[mv.from];
  const side = checkersOwner(piece);
  board[mv.from] = null;
  if (mv.captured >= 0) board[mv.captured] = null;
  board[mv.to] = piece;

  const toRow = mv.to >> 3;
  let nextTurn = side === 'r' ? 'b' : 'r';
  let chainFrom = -1;

  if (mv.captured >= 0) {
    const more = checkersCapturesFor(board, mv.to);
    if (more.length > 0) {
      nextTurn = side;
      chainFrom = mv.to;
    }
  }

  // Coroação ao encerrar o lance na última fileira
  if (chainFrom < 0) {
    if (piece === 'r' && toRow === 0) board[mv.to] = 'R';
    if (piece === 'b' && toRow === 7) board[mv.to] = 'B';
  }

  const next = {
    board,
    turn: nextTurn,
    chainFrom,
    status: 'playing',
    winner: null,
    lastMove: { from: mv.from, to: mv.to, captured: mv.captured },
  };
  const nextMoves = checkersLegalMoves(next);
  if (nextMoves.length === 0) {
    next.status = 'win';
    next.winner = side;
  }
  return next;
}

function checkersScore(state, aiSide) {
  if (state.winner) return state.winner === aiSide ? 10000 : -10000;
  let score = 0;
  for (let sq = 0; sq < 64; sq++) {
    const p = state.board[sq];
    if (!p) continue;
    const owner = checkersOwner(p);
    const r = sq >> 3;
    const c = sq & 7;
    const isKing = p === 'R' || p === 'B';
    let v = isKing ? 245 : 100;
    if (!isKing) {
      v += (owner === 'r' ? (7 - r) : r) * 6;
      if ((owner === 'r' && r === 7) || (owner === 'b' && r === 0)) v += 14;
    }
    if (c >= 2 && c <= 5 && r >= 2 && r <= 5) v += 10;
    score += owner === aiSide ? v : -v;
  }
  return score;
}

function checkersAlphaBeta(state, depth, alpha, beta, aiSide) {
  if (depth <= 0 || state.winner) return checkersScore(state, aiSide);
  const moves = checkersLegalMoves(state);
  if (!moves.length) return state.turn === aiSide ? -10000 : 10000;
  const maxing = state.turn === aiSide;
  if (maxing) {
    let best = -Infinity;
    for (const mv of moves) {
      const next = checkersApply(state, mv);
      const val = checkersAlphaBeta(next, next.chainFrom >= 0 ? depth : depth - 1, alpha, beta, aiSide);
      if (val > best) best = val;
      if (best > alpha) alpha = best;
      if (beta <= alpha) break;
    }
    return best;
  }
  let best = Infinity;
  for (const mv of moves) {
    const next = checkersApply(state, mv);
    const val = checkersAlphaBeta(next, next.chainFrom >= 0 ? depth : depth - 1, alpha, beta, aiSide);
    if (val < best) best = val;
    if (best < beta) beta = best;
    if (beta <= alpha) break;
  }
  return best;
}

export function createCheckersEngine() {
  let state = initialCheckersState();

  return {
    getState() {
      return { ...state, board: state.board.slice() };
    },
    reset() {
      state = initialCheckersState();
      return this.getState();
    },
    legalMoves(fromSq = null) {
      if (state.winner) return [];
      const all = checkersLegalMoves(state);
      return fromSq === null ? all : all.filter((m) => m.from === fromSq);
    },
    makeMove(from, to) {
      if (state.winner) return null;
      const legal = checkersLegalMoves(state);
      const match = legal.find((m) => m.from === from && m.to === to);
      if (!match) return null;
      state = checkersApply(state, match);
      return { move: match, state: this.getState() };
    },
    chooseAiMove(difficulty = 'esperto') {
      if (state.winner) return null;
      const moves = checkersLegalMoves(state);
      if (!moves.length) return null;
      const aiSide = state.turn;
      const depth = difficulty === 'mestre' ? 4 : difficulty === 'esperto' ? 3 : 2;
      const scored = moves.map((mv) => {
        const next = checkersApply(state, mv);
        const val = checkersAlphaBeta(next, depth - 1, -Infinity, Infinity, aiSide);
        const jitter = difficulty === 'casual' ? (Math.random() - 0.5) * 85 : (Math.random() - 0.5) * 6;
        return { mv, score: val + jitter };
      });
      scored.sort((a, b) => b.score - a.score);
      return scored[0].mv;
    },
  };
}

// =========================================================================
// 3. ENGINE DE LIGUE 4 (7×6 + JANELAS DE 4 + ALPHA-BETA)
// =========================================================================

const C4_ROWS = 6;
const C4_COLS = 7;
const C4_COL_ORDER = Object.freeze([3, 2, 4, 1, 5, 0, 6]);

function c4FindWin(board) {
  const dirs = [[0, 1], [1, 0], [1, 1], [1, -1]];
  for (let r = 0; r < C4_ROWS; r++) {
    for (let c = 0; c < C4_COLS; c++) {
      const v = board[r * C4_COLS + c];
      if (!v) continue;
      for (const [dr, dc] of dirs) {
        const r3 = r + dr * 3;
        const c3 = c + dc * 3;
        if (r3 < 0 || r3 >= C4_ROWS || c3 < 0 || c3 >= C4_COLS) continue;
        if (
          board[(r + dr) * C4_COLS + (c + dc)] === v &&
          board[(r + dr * 2) * C4_COLS + (c + dc * 2)] === v &&
          board[r3 * C4_COLS + c3] === v
        ) {
          return {
            winner: v,
            cells: [
              [r, c],
              [r + dr, c + dc],
              [r + dr * 2, c + dc * 2],
              [r3, c3],
            ],
          };
        }
      }
    }
  }
  return null;
}

function c4WindowScore(a, b, c, d, ai) {
  const opp = ai === 1 ? 2 : 1;
  let aiCnt = 0;
  let oppCnt = 0;
  let empty = 0;
  for (const v of [a, b, c, d]) {
    if (v === ai) aiCnt++;
    else if (v === opp) oppCnt++;
    else empty++;
  }
  if (aiCnt === 4) return 10000;
  if (oppCnt === 4) return -10000;
  if (aiCnt === 3 && empty === 1) return 14;
  if (aiCnt === 2 && empty === 2) return 3;
  if (oppCnt === 3 && empty === 1) return -16;
  if (oppCnt === 2 && empty === 2) return -2;
  return 0;
}

function c4Score(board, ai) {
  let score = 0;
  for (let r = 0; r < C4_ROWS; r++) {
    if (board[r * C4_COLS + 3] === ai) score += 6;
    if (board[r * C4_COLS + 2] === ai || board[r * C4_COLS + 4] === ai) score += 2;
  }
  for (let r = 0; r < C4_ROWS; r++) {
    for (let c = 0; c < C4_COLS - 3; c++) {
      score += c4WindowScore(board[r * 7 + c], board[r * 7 + c + 1], board[r * 7 + c + 2], board[r * 7 + c + 3], ai);
    }
  }
  for (let c = 0; c < C4_COLS; c++) {
    for (let r = 0; r < C4_ROWS - 3; r++) {
      score += c4WindowScore(board[r * 7 + c], board[(r + 1) * 7 + c], board[(r + 2) * 7 + c], board[(r + 3) * 7 + c], ai);
    }
  }
  for (let r = 0; r < C4_ROWS - 3; r++) {
    for (let c = 0; c < C4_COLS - 3; c++) {
      score += c4WindowScore(board[r * 7 + c], board[(r + 1) * 7 + c + 1], board[(r + 2) * 7 + c + 2], board[(r + 3) * 7 + c + 3], ai);
      score += c4WindowScore(board[(r + 3) * 7 + c], board[(r + 2) * 7 + c + 1], board[(r + 1) * 7 + c + 2], board[r * 7 + c + 3], ai);
    }
  }
  return score;
}

function c4LowestRow(board, col) {
  for (let r = C4_ROWS - 1; r >= 0; r--) {
    if (board[r * C4_COLS + col] === 0) return r;
  }
  return -1;
}

function c4AlphaBeta(board, depth, alpha, beta, turn, ai) {
  const win = c4FindWin(board);
  if (win) return win.winner === ai ? 100000 + depth * 10 : -100000 - depth * 10;
  const cols = C4_COL_ORDER.filter((c) => board[c] === 0);
  if (!cols.length) return 0;
  if (depth <= 0) return c4Score(board, ai);

  const maxing = turn === ai;
  const nextTurn = turn === 1 ? 2 : 1;
  if (maxing) {
    let best = -Infinity;
    for (const col of cols) {
      const r = c4LowestRow(board, col);
      board[r * C4_COLS + col] = turn;
      const val = c4AlphaBeta(board, depth - 1, alpha, beta, nextTurn, ai);
      board[r * C4_COLS + col] = 0;
      if (val > best) best = val;
      if (best > alpha) alpha = best;
      if (beta <= alpha) break;
    }
    return best;
  }
  let best = Infinity;
  for (const col of cols) {
    const r = c4LowestRow(board, col);
    board[r * C4_COLS + col] = turn;
    const val = c4AlphaBeta(board, depth - 1, alpha, beta, nextTurn, ai);
    board[r * C4_COLS + col] = 0;
    if (val < best) best = val;
    if (best < beta) beta = best;
    if (beta <= alpha) break;
  }
  return best;
}

export function createConnect4Engine() {
  let board = new Array(C4_ROWS * C4_COLS).fill(0);
  let turn = 1;
  let winner = null;
  let winCells = [];
  let lastDrop = null;

  function snapshot() {
    return {
      rows: C4_ROWS,
      cols: C4_COLS,
      board: board.slice(),
      turn,
      winner,
      winCells: winCells.map((p) => p.slice()),
      lastDrop: lastDrop ? { ...lastDrop } : null,
      status: winner === 'draw' ? 'draw' : winner ? 'win' : 'playing',
    };
  }

  return {
    getState: snapshot,
    reset() {
      board = new Array(C4_ROWS * C4_COLS).fill(0);
      turn = 1;
      winner = null;
      winCells = [];
      lastDrop = null;
      return snapshot();
    },
    legalCols() {
      if (winner) return [];
      const cols = [];
      for (let c = 0; c < C4_COLS; c++) if (board[c] === 0) cols.push(c);
      return cols;
    },
    drop(col) {
      if (winner || !Number.isInteger(col) || col < 0 || col >= C4_COLS) return null;
      const r = c4LowestRow(board, col);
      if (r < 0) return null;
      const player = turn;
      board[r * C4_COLS + col] = player;
      lastDrop = { row: r, col, player };
      const win = c4FindWin(board);
      if (win) {
        winner = win.winner;
        winCells = win.cells;
      } else if (board.every((v) => v !== 0)) {
        winner = 'draw';
      } else {
        turn = player === 1 ? 2 : 1;
      }
      return { row: r, col, player, state: snapshot() };
    },
    chooseAiMove(difficulty = 'esperto') {
      if (winner) return null;
      const cols = C4_COL_ORDER.filter((c) => board[c] === 0);
      if (!cols.length) return null;
      const ai = turn;
      const depth = difficulty === 'mestre' ? 5 : difficulty === 'esperto' ? 4 : 2;
      const scratch = board.slice();
      const scored = cols.map((col) => {
        const r = c4LowestRow(scratch, col);
        scratch[r * C4_COLS + col] = ai;
        const val = c4AlphaBeta(scratch, depth - 1, -Infinity, Infinity, ai === 1 ? 2 : 1, ai);
        scratch[r * C4_COLS + col] = 0;
        const jitter = difficulty === 'casual' ? (Math.random() - 0.5) * 45 : (Math.random() - 0.5) * 2;
        return { col, score: val + jitter };
      });
      scored.sort((a, b) => b.score - a.score);
      return scored[0].col;
    },
  };
}

// =========================================================================
// 4. ENGINE DE JOGO DA VELHA + IA MINIMAX PERFEITA
// =========================================================================

const TTT_LINES = Object.freeze([
  [0, 1, 2], [3, 4, 5], [6, 7, 8],
  [0, 3, 6], [1, 4, 7], [2, 5, 8],
  [0, 4, 8], [2, 4, 6],
]);

function tttWin(board) {
  for (const line of TTT_LINES) {
    const v = board[line[0]];
    if (v && v === board[line[1]] && v === board[line[2]]) return { winner: v, line };
  }
  return null;
}

function tttMinimax(board, turn, ai, depth) {
  const w = tttWin(board);
  if (w) return w.winner === ai ? 20 - depth : depth - 20;
  if (board.every(Boolean)) return 0;
  const opp = ai === 'X' ? 'O' : 'X';
  const maxing = turn === ai;
  let best = maxing ? -Infinity : Infinity;
  for (let i = 0; i < 9; i++) {
    if (board[i]) continue;
    board[i] = turn;
    const score = tttMinimax(board, turn === 'X' ? 'O' : 'X', ai, depth + 1);
    board[i] = null;
    if (maxing ? score > best : score < best) best = score;
  }
  return best;
}

export function createTicTacToeEngine() {
  let board = new Array(9).fill(null);
  let turn = 'X';
  let winner = null;
  let winLine = [];

  const snap = () => ({
    board: board.slice(),
    turn,
    winner,
    winLine: winLine.slice(),
    status: winner === 'draw' ? 'draw' : winner ? 'win' : 'playing',
  });

  return {
    getState: snap,
    reset() {
      board = new Array(9).fill(null);
      turn = 'X';
      winner = null;
      winLine = [];
      return snap();
    },
    play(idx) {
      if (winner || !Number.isInteger(idx) || idx < 0 || idx > 8 || board[idx]) return null;
      board[idx] = turn;
      const w = tttWin(board);
      if (w) {
        winner = w.winner;
        winLine = w.line;
      } else if (board.every(Boolean)) {
        winner = 'draw';
      } else {
        turn = turn === 'X' ? 'O' : 'X';
      }
      return { idx, state: snap() };
    },
    chooseAiMove(difficulty = 'esperto') {
      if (winner) return null;
      const open = [];
      for (let i = 0; i < 9; i++) if (!board[i]) open.push(i);
      if (!open.length) return null;
      if (difficulty === 'casual' && Math.random() < 0.55) {
        return open[Math.floor(Math.random() * open.length)];
      }
      const ai = turn;
      const scratch = board.slice();
      const scored = open.map((idx) => {
        scratch[idx] = ai;
        const score = tttMinimax(scratch, ai === 'X' ? 'O' : 'X', ai, 0);
        scratch[idx] = null;
        return { idx, score };
      });
      scored.sort((a, b) => b.score - a.score);
      if (difficulty === 'esperto' && scored.length > 1 && Math.random() < 0.25) {
        return scored[1].idx;
      }
      return scored[0].idx;
    },
  };
}

// =========================================================================
// 5. ENGINE DE PONG 60 FPS (LOCAL, KAMI AI E P2P <= 20 HZ)
// =========================================================================

const PONG_PAD_H = 210;
const PONG_PAD_HALF = PONG_PAD_H / 2;
const PONG_WIN_SCORE = 7;

export function createPongState() {
  const dir = Math.random() < 0.5 ? 1 : -1;
  return {
    bx: 500,
    by: 500,
    vx: dir * 500,
    vy: (Math.random() - 0.5) * 340,
    p1: 500,
    p2: 500,
    s1: 0,
    s2: 0,
    winner: 0,
    seq: 0,
    flash: 0,
    trail: [],
  };
}

function resetPongBall(st, serveDir) {
  st.bx = 500;
  st.by = 500;
  st.vx = serveDir * 500;
  st.vy = (Math.random() - 0.5) * 320;
  st.trail = [];
}

export function stepPong(st, dtSec, { aiRight = false, difficulty = 'esperto', servePause = false } = {}) {
  if (st.winner || servePause) return st;
  const dt = Math.min(0.05, Math.max(0.001, dtSec));
  if (st.flash > 0) st.flash = Math.max(0, st.flash - dt);

  if (aiRight) {
    const speed = difficulty === 'mestre' ? 760 : difficulty === 'esperto' ? 540 : 370;
    const deadzone = difficulty === 'mestre' ? 14 : difficulty === 'esperto' ? 32 : 58;
    const target = st.vx > 0 ? st.by : 500;
    const diff = target - st.p2;
    if (Math.abs(diff) > deadzone) {
      st.p2 = Math.max(PONG_PAD_HALF, Math.min(1000 - PONG_PAD_HALF, st.p2 + Math.sign(diff) * Math.min(Math.abs(diff), speed * dt)));
    }
  }

  st.trail.push([st.bx, st.by]);
  if (st.trail.length > 5) st.trail.shift();

  st.bx += st.vx * dt;
  st.by += st.vy * dt;

  // Teto / chão
  if (st.by <= 20) { st.by = 20; st.vy = Math.abs(st.vy); }
  else if (st.by >= 980) { st.by = 980; st.vy = -Math.abs(st.vy); }

  // Raquete esquerda (x = 56)
  if (st.vx < 0 && st.bx <= 74 && st.bx >= 34 && Math.abs(st.by - st.p1) <= PONG_PAD_HALF + 18) {
    const rel = Math.max(-1, Math.min(1, (st.by - st.p1) / PONG_PAD_HALF));
    const speed = Math.min(920, Math.abs(st.vx) * 1.06 + 18);
    st.bx = 75;
    st.vx = speed;
    st.vy = rel * speed * 0.72;
    st.flash = 0.12;
  }

  // Raquete direita (x = 944)
  if (st.vx > 0 && st.bx >= 926 && st.bx <= 966 && Math.abs(st.by - st.p2) <= PONG_PAD_HALF + 18) {
    const rel = Math.max(-1, Math.min(1, (st.by - st.p2) / PONG_PAD_HALF));
    const speed = Math.min(920, Math.abs(st.vx) * 1.06 + 18);
    st.bx = 925;
    st.vx = -speed;
    st.vy = rel * speed * 0.72;
    st.flash = 0.12;
  }

  // Pontuação
  if (st.bx < 0) {
    st.s2++;
    if (st.s2 >= PONG_WIN_SCORE) st.winner = 2;
    else resetPongBall(st, 1);
  } else if (st.bx > 1000) {
    st.s1++;
    if (st.s1 >= PONG_WIN_SCORE) st.winner = 1;
    else resetPongBall(st, -1);
  }

  st.seq++;
  return st;
}

// =========================================================================
// 6. PIXEL-ART 16-BIT PARA PEÇAS DE XADREZ (12×12)
// =========================================================================

const CHESS_SPRITES = Object.freeze({
  P: [
    '............',
    '....####....',
    '...#HFF#....',
    '...#FFS#....',
    '....####....',
    '....#FF#....',
    '...#HFFS#...',
    '...#FFSS#...',
    '..########..',
    '..#HFFFFS#..',
    '..########..',
    '............',
  ],
  R: [
    '............',
    '..##.##.##..',
    '..#H##F##S..',
    '..#HFFFFS#..',
    '...######...',
    '...#HFFS#...',
    '...#HFFS#...',
    '...#FFSS#...',
    '..########..',
    '..#HFFFFS#..',
    '..########..',
    '............',
  ],
  N: [
    '............',
    '....#####...',
    '...#HFFFF#..',
    '..#H#FFFFS#.',
    '..#HFFFFSS#.',
    '...###FFSS#.',
    '....#HFFSS#.',
    '...#HFFFSS#.',
    '..########..',
    '..#HFFFFS#..',
    '..########..',
    '............',
  ],
  B: [
    '.....##.....',
    '....#HF#....',
    '...#HFFS#...',
    '...#F#FS#...',
    '...#HFFS#...',
    '....####....',
    '...#HFFS#...',
    '...#FFSS#...',
    '..########..',
    '..#HFFFFS#..',
    '..########..',
    '............',
  ],
  Q: [
    '..#..##..#..',
    '.#H##HF##S#.',
    '..#HFFFFS#..',
    '..#H#FF#S#..',
    '...#HFFS#...',
    '...#HFFS#...',
    '...#FFSS#...',
    '..########..',
    '..#HFFFFS#..',
    '..########..',
    '............',
    '............',
  ],
  K: [
    '.....##.....',
    '....####....',
    '.....##.....',
    '..###HF###..',
    '.#HFF##FFS#.',
    '..#HFFFFS#..',
    '...#HFFS#...',
    '...#FFSS#...',
    '..########..',
    '..#HFFFFS#..',
    '..########..',
    '............',
  ],
});

function drawChessPiece(g, piece, x, y, cellSize) {
  const sprite = CHESS_SPRITES[piece[1]];
  if (!sprite) return;
  const isWhite = piece[0] === 'w';
  const palette = isWhite
    ? { '#': '#0c0d1c', F: '#fff1cc', H: '#ffffff', S: '#d4ab6a' }
    : { '#': '#090a14', F: '#3a3461', H: '#7c78b8', S: '#1e1938' };
  const px = Math.max(2, Math.floor((cellSize * 0.86) / 12));
  const total = px * 12;
  const ox = Math.floor(x + (cellSize - total) / 2);
  const oy = Math.floor(y + (cellSize - total) / 2);

  for (let row = 0; row < 12; row++) {
    const line = sprite[row];
    for (let col = 0; col < 12; col++) {
      const ch = line[col];
      if (ch === '.') continue;
      g.fillStyle = palette[ch];
      g.fillRect(ox + col * px, oy + row * px, px, px);
    }
  }
}

// =========================================================================
// 7. INTERFACE MODAL 16-BIT RESPONSIVA (mountMiniArcade)
// =========================================================================

function el(parent, tag, cls = '', text = '', id = '') {
  const node = document.createElement(tag);
  if (id) node.id = id;
  if (cls) node.className = cls;
  if (tag === 'button') node.type = 'button';
  if (text) node.textContent = text;
  if (parent) parent.append(node);
  return node;
}

export function mountMiniArcade(ctx) {
  const abort = new AbortController();
  const { signal } = abort;
  let destroyed = false;

  // Botão na toolbar social
  const openBtn = el(ctx.toolbar, 'button', 'ma-toolbar-btn', '🕹️ Mini-Arcade', 'mini-arcade-open');
  openBtn.title = 'Xadrez, Damas, Ligue 4, Pong 60 FPS e Velha — P2P ou contra a Kami';
  openBtn.setAttribute('aria-haspopup', 'dialog');

  // Banner discreto no palco quando um amigo desafia no P2P
  const inviteBanner = el(ctx.stage || document.body, 'button', 'ma-invite-banner', '');
  inviteBanner.hidden = true;

  // Modal principal 16-bit
  const dialog = el(document.body, 'dialog', 'ma-dialog', '', 'mini-arcade-dialog');
  dialog.setAttribute('aria-labelledby', 'mini-arcade-title');

  const head = el(dialog, 'header', 'ma-head');
  const titleWrap = el(head, 'div', 'ma-title-wrap');
  el(titleWrap, 'h2', 'ma-title', '🕹️ Mini-Arcade 16-bit', 'mini-arcade-title');
  const subtitleEl = el(titleWrap, 'span', 'ma-subtitle', 'PC × Celular a 60 FPS ou solo contra a Kami');
  const closeBtn = el(head, 'button', 'ma-close', '×');
  closeBtn.setAttribute('aria-label', 'Fechar Mini-Arcade');

  // Barra de modo adversário (Kami AI vs Sala P2P) + dificuldade
  const modeBar = el(dialog, 'div', 'ma-mode-bar');
  const oppGroup = el(modeBar, 'div', 'ma-seg-group');
  oppGroup.setAttribute('role', 'group');
  oppGroup.setAttribute('aria-label', 'Escolher adversário');
  const btnVsKami = el(oppGroup, 'button', 'ma-seg-btn', '🤖 Jogar com a Kami');
  const btnVsRoom = el(oppGroup, 'button', 'ma-seg-btn', '👥 Sala P2P (PC × Celular)');

  const diffGroup = el(modeBar, 'div', 'ma-diff-group');
  diffGroup.setAttribute('role', 'group');
  diffGroup.setAttribute('aria-label', 'Dificuldade da Kami');
  const diffButtons = new Map();
  for (const [id, label] of [['casual', 'Casual'], ['esperto', 'Esperto'], ['mestre', 'Mestre']]) {
    const b = el(diffGroup, 'button', 'ma-diff-btn', label);
    b.dataset.diff = id;
    diffButtons.set(id, b);
  }

  const p2pGroup = el(modeBar, 'div', 'ma-p2p-group');
  p2pGroup.hidden = true;
  const p2pPeerLabel = el(p2pGroup, 'span', 'ma-p2p-peer', 'Sala pronta');
  const challengeBtn = el(p2pGroup, 'button', 'ma-action-btn ma-btn-gold', '⚔ Desafiar Sala');

  // Seletor de 5 jogos em 1 clique
  const gameTabs = el(dialog, 'nav', 'ma-game-tabs');
  gameTabs.setAttribute('aria-label', 'Escolher jogo do Mini-Arcade');
  const tabButtons = new Map();
  for (const meta of ARCADE_GAME_META) {
    const b = el(gameTabs, 'button', 'ma-tab-btn', meta.short);
    b.dataset.game = meta.id;
    tabButtons.set(meta.id, b);
  }

  // Placar + turno + revanche
  const hud = el(dialog, 'div', 'ma-hud');
  const scoreBox = el(hud, 'div', 'ma-score');
  const p1ScoreEl = el(scoreBox, 'span', 'ma-score-p1', 'Você: 0');
  el(scoreBox, 'span', 'ma-score-vs', '×');
  const p2ScoreEl = el(scoreBox, 'span', 'ma-score-p2', 'Kami: 0');
  const statusPill = el(hud, 'span', 'ma-status', 'Sua vez');
  statusPill.setAttribute('role', 'status');
  const rematchBtn = el(hud, 'button', 'ma-action-btn', '↻ Revanche');

  // Palco do tabuleiro / Pong
  const boardWrap = el(dialog, 'div', 'ma-board-wrap');
  const canvas = el(boardWrap, 'canvas', 'ma-canvas');
  canvas.width = 480;
  canvas.height = 480;
  const g = canvas.getContext('2d');

  // Rodapé de falas da Kami + dica de controle
  const footer = el(dialog, 'footer', 'ma-footer');
  const kamiLineEl = el(footer, 'div', 'ma-kami-line', '🤖 Kami: Bora jogar! Escolha qualquer clássico acima.');
  const tipEl = el(footer, 'span', 'ma-tip', 'Toque ou clique para jogar');

  // ---------- Estado da sessão Mini-Arcade ----------
  let activeGame = 'chess';
  let opponentMode = 'kami'; // 'kami' | 'p2p'
  let difficulty = 'esperto';
  let matchId = freshMatchId();
  let moveSeq = 0;
  let localSide = 0; // 0 = P1 (Brancas / Vermelho / Amarelo / Esquerda / X), 1 = P2
  let p2pPeerId = null;
  let p2pPeerName = 'Amigo';
  let p2pActive = false;
  let pendingInvite = null; // { peerId, peerName, matchId, game, hostSide }
  let awardedMatches = new Set();

  const sessionScore = { me: 0, opp: 0 };

  // Engines
  const chess = createChessEngine();
  const checkers = createCheckersEngine();
  const connect4 = createConnect4Engine();
  const ttt = createTicTacToeEngine();
  let pong = createPongState();

  // Estado interativo de seleção / animações
  let selectedSq = -1;
  let c4HoverCol = -1;
  let c4DropAnim = null; // { col, targetRow, y, vy, player }
  let rafId = 0;
  let lastFrameAt = 0;
  let aiTimer = 0;
  let lastPongSendAt = 0;
  let lastPongInputY = 500;
  let pongKeys = { up: false, down: false };
  let pongPointerActive = false;
  let kamiSpeech = pickLine('start');

  // ---------- Controle rigoroso de rAF e timers (Invariante P0) ----------

  function stopLoops() {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    if (aiTimer) {
      clearTimeout(aiTimer);
      aiTimer = 0;
    }
    pongKeys.up = false;
    pongKeys.down = false;
    pongPointerActive = false;
  }

  function needsRaf() {
    if (destroyed || !dialog.open) return false;
    if (activeGame === 'pong' && !pong.winner) return true;
    if (activeGame === 'connect4' && c4DropAnim) return true;
    return false;
  }

  function ensureRaf() {
    if (!needsRaf()) {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      return;
    }
    if (!rafId) {
      lastFrameAt = performance.now();
      rafId = requestAnimationFrame(loopFrame);
    }
  }

  function setKamiSpeech(text) {
    kamiSpeech = text;
    const prefix = opponentMode === 'kami' ? '🤖 Kami: ' : '🕹️ Sala: ';
    kamiLineEl.textContent = prefix + text;
  }

  function rewardIfFinished(didWin) {
    if (awardedMatches.has(matchId)) return;
    awardedMatches.add(matchId);
    if (awardedMatches.size > 64) awardedMatches.delete(awardedMatches.values().next().value);
    window.dispatchEvent(new CustomEvent('kami-game-end', { detail: { id: 'arcade:' + matchId, bonus: Boolean(didWin) } }));
  }

  function isMyTurn() {
    if (activeGame === 'pong') return true;
    if (activeGame === 'chess') {
      const st = chess.getState();
      if (st.winner) return false;
      return (st.turn === 'w' ? 0 : 1) === localSide;
    }
    if (activeGame === 'checkers') {
      const st = checkers.getState();
      if (st.winner) return false;
      return (st.turn === 'r' ? 0 : 1) === localSide;
    }
    if (activeGame === 'connect4') {
      const st = connect4.getState();
      if (st.winner) return false;
      return (st.turn === 1 ? 0 : 1) === localSide;
    }
    if (activeGame === 'ttt') {
      const st = ttt.getState();
      if (st.winner) return false;
      return (st.turn === 'X' ? 0 : 1) === localSide;
    }
    return false;
  }

  function getRoomOpponents() {
    const myId = ctx.getClient?.()?.localPeerId;
    return (ctx.getParticipants?.() || []).filter((p) => p.id && p.id !== myId);
  }

  function syncCanvasDimensions() {
    const targetW = activeGame === 'pong' ? 540 : activeGame === 'connect4' ? 490 : 480;
    const targetH = activeGame === 'pong' ? 360 : activeGame === 'connect4' ? 420 : 480;
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    canvas.dataset.game = activeGame;
  }

  function updateHud() {
    for (const [id, b] of tabButtons) b.setAttribute('aria-pressed', String(id === activeGame));
    btnVsKami.setAttribute('aria-pressed', String(opponentMode === 'kami'));
    btnVsRoom.setAttribute('aria-pressed', String(opponentMode === 'p2p'));
    for (const [id, b] of diffButtons) b.setAttribute('aria-pressed', String(id === difficulty));
    diffGroup.hidden = opponentMode !== 'kami';
    p2pGroup.hidden = opponentMode !== 'p2p';

    const oppName = opponentMode === 'kami' ? 'Kami' : (p2pActive ? p2pPeerName : 'Sala');
    p1ScoreEl.textContent = `Você: ${sessionScore.me}`;
    p2ScoreEl.textContent = `${oppName}: ${sessionScore.opp}`;

    const others = getRoomOpponents();
    if (opponentMode === 'p2p') {
      p2pPeerLabel.textContent = p2pActive
        ? `Ao vivo com ${p2pPeerName}`
        : others.length
          ? `${others.length} ${others.length === 1 ? 'amigo' : 'amigos'} na sala`
          : 'Sem amigos na sala (jogue com a Kami!)';
      challengeBtn.disabled = others.length === 0;
    }

    let statusText = '';
    let statusKind = 'normal';
    if (activeGame === 'chess') {
      const st = chess.getState();
      if (st.winner === 'draw') { statusText = st.status === 'stalemate' ? 'Empate por afogamento!' : 'Empate!'; statusKind = 'draw'; }
      else if (st.winner) {
        const won = (st.winner === 'w' ? 0 : 1) === localSide;
        statusText = won ? 'Xeque-mate! Você venceu!' : `Xeque-mate! ${oppName} venceu!`;
        statusKind = won ? 'win' : 'lose';
      } else if (st.status === 'check') {
        statusText = isMyTurn() ? 'Xeque! Sua vez' : `Xeque! Vez de ${oppName}`;
        statusKind = 'warn';
      } else {
        statusText = isMyTurn() ? `Sua vez (${localSide === 0 ? 'Brancas' : 'Pretas'})` : `Vez de ${oppName}…`;
      }
      tipEl.textContent = 'Clique/toque na peça e depois na casa destacada';
    } else if (activeGame === 'checkers') {
      const st = checkers.getState();
      if (st.winner) {
        const won = (st.winner === 'r' ? 0 : 1) === localSide;
        statusText = won ? 'Vitória nas Damas!' : `${oppName} venceu!`;
        statusKind = won ? 'win' : 'lose';
      } else if (st.chainFrom >= 0) {
        statusText = isMyTurn() ? 'Captura múltipla! Continue saltando' : `${oppName} em cadeia…`;
        statusKind = 'warn';
      } else {
        statusText = isMyTurn() ? `Sua vez (${localSide === 0 ? 'Vermelhas' : 'Azuis'})` : `Vez de ${oppName}…`;
      }
      tipEl.textContent = 'Captura obrigatória · Dama desliza livre na diagonal';
    } else if (activeGame === 'connect4') {
      const st = connect4.getState();
      if (st.winner === 'draw') { statusText = 'Empate! Tabuleiro cheio'; statusKind = 'draw'; }
      else if (st.winner) {
        const won = (st.winner === 1 ? 0 : 1) === localSide;
        statusText = won ? 'Ligue 4! Você venceu!' : `${oppName} alinhou 4!`;
        statusKind = won ? 'win' : 'lose';
      } else {
        statusText = isMyTurn() ? `Sua vez (${localSide === 0 ? 'Ouro' : 'Rosa'})` : `Vez de ${oppName}…`;
      }
      tipEl.textContent = 'Toque em qualquer coluna para soltar a ficha';
    } else if (activeGame === 'ttt') {
      const st = ttt.getState();
      if (st.winner === 'draw') { statusText = 'Deu velha! Empate'; statusKind = 'draw'; }
      else if (st.winner) {
        const won = (st.winner === 'X' ? 0 : 1) === localSide;
        statusText = won ? 'Você venceu na Velha!' : `${oppName} venceu!`;
        statusKind = won ? 'win' : 'lose';
      } else {
        statusText = isMyTurn() ? `Sua vez (${localSide === 0 ? 'X' : 'O'})` : `Vez de ${oppName}…`;
      }
      tipEl.textContent = 'Alinhe 3 símbolos na linha, coluna ou diagonal';
    } else if (activeGame === 'pong') {
      if (pong.winner) {
        const won = (pong.winner - 1) === localSide;
        statusText = won ? 'Vitória no Pong!' : `${oppName} venceu (${pong.s1}×${pong.s2})!`;
        statusKind = won ? 'win' : 'lose';
      } else {
        statusText = `Pong 60 FPS · ${pong.s1} × ${pong.s2} (vai até ${PONG_WIN_SCORE})`;
      }
      tipEl.textContent = 'Arraste na tela (Celular/Mouse) ou use W/S e ↑/↓';
    }

    statusPill.textContent = statusText;
    statusPill.dataset.kind = statusKind;
    subtitleEl.textContent = opponentMode === 'kami'
      ? `Solo contra a Kami (${difficulty})`
      : p2pActive
        ? `Duelo P2P com ${p2pPeerName}`
        : 'Modo Sala P2P (PC × Celular)';
  }

  function resetActiveEngine({ newId = true, side = 0 } = {}) {
    if (aiTimer) { clearTimeout(aiTimer); aiTimer = 0; }
    if (newId) matchId = freshMatchId();
    moveSeq = 0;
    localSide = side;
    selectedSq = -1;
    c4DropAnim = null;
    if (activeGame === 'chess') chess.reset();
    else if (activeGame === 'checkers') checkers.reset();
    else if (activeGame === 'connect4') connect4.reset();
    else if (activeGame === 'ttt') ttt.reset();
    else if (activeGame === 'pong') pong = createPongState();
    syncCanvasDimensions();
    updateHud();
    render();
    ensureRaf();
  }

  function recordResultIfEnded(prevHadWinner) {
    if (prevHadWinner) return;
    let winner = null;
    let iWon = false;
    if (activeGame === 'chess') {
      const st = chess.getState();
      winner = st.winner;
      iWon = winner && winner !== 'draw' && (winner === 'w' ? 0 : 1) === localSide;
    } else if (activeGame === 'checkers') {
      const st = checkers.getState();
      winner = st.winner;
      iWon = winner && (winner === 'r' ? 0 : 1) === localSide;
    } else if (activeGame === 'connect4') {
      const st = connect4.getState();
      winner = st.winner;
      iWon = winner && winner !== 'draw' && (winner === 1 ? 0 : 1) === localSide;
    } else if (activeGame === 'ttt') {
      const st = ttt.getState();
      winner = st.winner;
      iWon = winner && winner !== 'draw' && (winner === 'X' ? 0 : 1) === localSide;
    } else if (activeGame === 'pong' && pong.winner) {
      winner = pong.winner;
      iWon = (pong.winner - 1) === localSide;
    }
    if (!winner) return;
    if (winner === 'draw') {
      setKamiSpeech(pickLine('draw'));
      rewardIfFinished(false);
    } else if (iWon) {
      sessionScore.me++;
      setKamiSpeech(pickLine('playerWin'));
      rewardIfFinished(true);
    } else {
      sessionScore.opp++;
      setKamiSpeech(opponentMode === 'kami' ? pickLine('kamiWin') : `${p2pPeerName} levou essa! Bora revanche!`);
      rewardIfFinished(false);
    }
    updateHud();
  }

  function scheduleKamiAiTurn() {
    if (destroyed || !dialog.open || opponentMode !== 'kami' || activeGame === 'pong') return;
    if (isMyTurn()) return;
    if (aiTimer) clearTimeout(aiTimer);
    aiTimer = setTimeout(() => {
      aiTimer = 0;
      if (destroyed || !dialog.open || opponentMode !== 'kami' || isMyTurn()) return;
      if (activeGame === 'chess') {
        const before = Boolean(chess.getState().winner);
        const mv = chess.chooseAiMove(difficulty);
        if (!mv) return;
        const res = chess.makeMove(mv.from, mv.to, 'q');
        if (res) {
          if (res.state.status === 'check') setKamiSpeech(pickLine('check'));
          else if (!res.state.winner) setKamiSpeech(pickLine('move'));
          recordResultIfEnded(before);
        }
      } else if (activeGame === 'checkers') {
        const before = Boolean(checkers.getState().winner);
        const mv = checkers.chooseAiMove(difficulty);
        if (!mv) return;
        const res = checkers.makeMove(mv.from, mv.to);
        if (res) {
          recordResultIfEnded(before);
          if (!res.state.winner && !isMyTurn()) scheduleKamiAiTurn();
          else if (!res.state.winner) setKamiSpeech(pickLine('move'));
        }
      } else if (activeGame === 'connect4') {
        const before = Boolean(connect4.getState().winner);
        const col = connect4.chooseAiMove(difficulty);
        if (col === null) return;
        const res = connect4.drop(col);
        if (res) {
          c4DropAnim = { col: res.col, targetRow: res.row, y: -0.8, vy: 0, player: res.player };
          if (!res.state.winner) setKamiSpeech(pickLine('move'));
          recordResultIfEnded(before);
          ensureRaf();
        }
      } else if (activeGame === 'ttt') {
        const before = Boolean(ttt.getState().winner);
        const idx = ttt.chooseAiMove(difficulty);
        if (idx === null) return;
        const res = ttt.play(idx);
        if (res) {
          if (!res.state.winner) setKamiSpeech(pickLine('move'));
          recordResultIfEnded(before);
        }
      }
      updateHud();
      render();
    }, 350);
  }

  function sendPacket(packet, peerId) {
    if (!validMiniArcadePacket(packet)) return false;
    return Boolean(ctx.send?.(packet, peerId));
  }

  function commitLocalMove(from, to, extra = '') {
    if (!isMyTurn()) return false;
    if (opponentMode === 'p2p' && !p2pActive) {
      ctx.notify?.('Clique em "Desafiar Sala" para começar o duelo P2P!');
      return false;
    }

    if (activeGame === 'chess') {
      const before = Boolean(chess.getState().winner);
      const res = chess.makeMove(from, to, extra || 'q');
      if (!res) return false;
      selectedSq = -1;
      moveSeq++;
      if (opponentMode === 'p2p') {
        sendPacket({ op: 'move', matchId, game: 'chess', seq: moveSeq, from, to, extra: res.move.promo ? 'q' : '' }, p2pPeerId || undefined);
      }
      if (res.state.status === 'check') setKamiSpeech(pickLine('check'));
      recordResultIfEnded(before);
      updateHud();
      render();
      if (opponentMode === 'kami' && !res.state.winner) scheduleKamiAiTurn();
      return true;
    }

    if (activeGame === 'checkers') {
      const before = Boolean(checkers.getState().winner);
      const res = checkers.makeMove(from, to);
      if (!res) return false;
      selectedSq = res.state.chainFrom >= 0 ? res.state.chainFrom : -1;
      moveSeq++;
      if (opponentMode === 'p2p') {
        sendPacket({ op: 'move', matchId, game: 'checkers', seq: moveSeq, from, to, extra: '' }, p2pPeerId || undefined);
      }
      recordResultIfEnded(before);
      updateHud();
      render();
      if (opponentMode === 'kami' && !res.state.winner && !isMyTurn()) scheduleKamiAiTurn();
      return true;
    }

    if (activeGame === 'connect4') {
      const before = Boolean(connect4.getState().winner);
      const res = connect4.drop(to);
      if (!res) return false;
      c4DropAnim = { col: res.col, targetRow: res.row, y: -0.8, vy: 0, player: res.player };
      moveSeq++;
      if (opponentMode === 'p2p') {
        sendPacket({ op: 'move', matchId, game: 'connect4', seq: moveSeq, from: -1, to, extra: '' }, p2pPeerId || undefined);
      }
      recordResultIfEnded(before);
      updateHud();
      render();
      ensureRaf();
      if (opponentMode === 'kami' && !res.state.winner) scheduleKamiAiTurn();
      return true;
    }

    if (activeGame === 'ttt') {
      const before = Boolean(ttt.getState().winner);
      const res = ttt.play(to);
      if (!res) return false;
      moveSeq++;
      if (opponentMode === 'p2p') {
        sendPacket({ op: 'move', matchId, game: 'ttt', seq: moveSeq, from: -1, to, extra: '' }, p2pPeerId || undefined);
      }
      recordResultIfEnded(before);
      updateHud();
      render();
      if (opponentMode === 'kami' && !res.state.winner) scheduleKamiAiTurn();
      return true;
    }
    return false;
  }

  // ---------- Renderização 16-bit no Canvas ----------

  function drawChessBoard() {
    const W = canvas.width;
    const cell = W / 8;
    const st = chess.getState();
    const flip = localSide === 1;
    const legal = selectedSq >= 0 ? chess.legalMoves(selectedSq) : [];
    const targetMap = new Map(legal.map((m) => [m.to, m]));
    const checkedKing = (st.status === 'check' || st.status === 'checkmate')
      ? st.board.indexOf(st.turn + 'K')
      : -1;

    for (let vr = 0; vr < 8; vr++) {
      for (let vc = 0; vc < 8; vc++) {
        const r = flip ? 7 - vr : vr;
        const c = flip ? 7 - vc : vc;
        const sq = r * 8 + c;
        const dark = (r + c) % 2 === 1;
        let fill = dark ? '#34416d' : '#c7d2f0';
        if (st.lastMove && (sq === st.lastMove.from || sq === st.lastMove.to)) {
          fill = dark ? '#565985' : '#e8dc95';
        }
        if (sq === selectedSq) fill = '#f5c84c';
        if (sq === checkedKing) fill = '#c92a42';

        const x = vc * cell;
        const y = vr * cell;
        g.fillStyle = fill;
        g.fillRect(x, y, cell, cell);

        // Coordenadas sutis nas bordas
        if (vc === 0) {
          g.fillStyle = dark ? '#c7d2f0' : '#263259';
          g.font = 'bold 11px monospace';
          g.fillText(String(8 - r), x + 3, y + 12);
        }
        if (vr === 7) {
          g.fillStyle = dark ? '#c7d2f0' : '#263259';
          g.font = 'bold 11px monospace';
          g.fillText('abcdefgh'[c], x + cell - 10, y + cell - 4);
        }

        const mv = targetMap.get(sq);
        if (mv) {
          if (st.board[sq] || mv.enPassant) {
            g.strokeStyle = '#ff5c8a';
            g.lineWidth = 4;
            g.strokeRect(x + 4, y + 4, cell - 8, cell - 8);
          } else {
            g.fillStyle = 'rgba(18, 22, 48, 0.45)';
            g.fillRect(x + cell * 0.36, y + cell * 0.36, cell * 0.28, cell * 0.28);
          }
        }

        if (st.board[sq]) drawChessPiece(g, st.board[sq], x, y, cell);
      }
    }
  }

  function drawCheckersBoard() {
    const W = canvas.width;
    const cell = W / 8;
    const st = checkers.getState();
    const flip = localSide === 1;
    const allLegal = checkers.legalMoves();
    const selectedMoves = selectedSq >= 0 ? allLegal.filter((m) => m.from === selectedSq) : [];
    const targetSet = new Set(selectedMoves.map((m) => m.to));
    const mustCaptureSet = new Set(allLegal.filter((m) => m.captured >= 0).map((m) => m.from));

    for (let vr = 0; vr < 8; vr++) {
      for (let vc = 0; vc < 8; vc++) {
        const r = flip ? 7 - vr : vr;
        const c = flip ? 7 - vc : vc;
        const sq = r * 8 + c;
        const dark = (r + c) % 2 === 1;
        const x = vc * cell;
        const y = vr * cell;
        g.fillStyle = dark ? '#26345c' : '#d6c9b4';
        if (st.lastMove && (sq === st.lastMove.from || sq === st.lastMove.to)) {
          g.fillStyle = dark ? '#3e4f7c' : '#e6d8a8';
        }
        if (sq === selectedSq) g.fillStyle = '#f5c84c';
        g.fillRect(x, y, cell, cell);

        if (targetSet.has(sq)) {
          g.fillStyle = '#4ade80';
          g.fillRect(x + cell * 0.32, y + cell * 0.32, cell * 0.36, cell * 0.36);
        }

        const p = st.board[sq];
        if (p) {
          const isRed = p === 'r' || p === 'R';
          const isKing = p === 'R' || p === 'B';
          const cx = x + cell / 2;
          const cy = y + cell / 2;
          const rad = cell * 0.35;

          if (mustCaptureSet.has(sq) && isMyTurn()) {
            g.strokeStyle = '#f5c84c';
            g.lineWidth = 3;
            g.strokeRect(x + 3, y + 3, cell - 6, cell - 6);
          }

          // Sombra 16-bit
          g.fillStyle = '#090c1a';
          g.fillRect(cx - rad - 2, cy - rad + 2, rad * 2 + 4, rad * 2 + 2);
          // Disco principal
          g.fillStyle = isRed ? '#e13b5c' : '#38bdf8';
          g.fillRect(cx - rad, cy - rad - 2, rad * 2, rad * 2);
          // Brilho superior
          g.fillStyle = isRed ? '#ff8fa3' : '#bae6fd';
          g.fillRect(cx - rad + 4, cy - rad + 1, rad * 2 - 8, 5);
          // Borda interna
          g.strokeStyle = '#090c1a';
          g.lineWidth = 2;
          g.strokeRect(cx - rad, cy - rad - 2, rad * 2, rad * 2);

          if (isKing) {
            g.fillStyle = '#ffe580';
            g.fillRect(cx - 10, cy - 6, 20, 10);
            g.fillRect(cx - 10, cy - 11, 4, 5);
            g.fillRect(cx - 2, cy - 12, 4, 6);
            g.fillRect(cx + 6, cy - 11, 4, 5);
          }
        }
      }
    }
  }

  function drawConnect4Board() {
    const W = canvas.width;
    const H = canvas.height;
    const cell = W / C4_COLS;
    const st = connect4.getState();
    const winKey = new Set(st.winCells.map(([r, c]) => r + ',' + c));

    g.fillStyle = '#192a63';
    g.fillRect(0, 0, W, H);

    // Destaque da coluna em hover
    if (c4HoverCol >= 0 && c4HoverCol < C4_COLS && isMyTurn() && !st.winner) {
      g.fillStyle = 'rgba(104, 225, 253, 0.16)';
      g.fillRect(c4HoverCol * cell, 0, cell, H);
    }

    for (let r = 0; r < C4_ROWS; r++) {
      for (let c = 0; c < C4_COLS; c++) {
        const cx = c * cell + cell / 2;
        const cy = r * cell + cell / 2;
        const rad = cell * 0.37;
        const isAnimatingHere = c4DropAnim && c4DropAnim.col === c && c4DropAnim.targetRow === r;
        const val = isAnimatingHere ? 0 : st.board[r * C4_COLS + c];

        // Buraco escuro
        g.fillStyle = '#0a0f24';
        g.fillRect(cx - rad - 2, cy - rad - 2, rad * 2 + 4, rad * 2 + 4);

        if (val) {
          g.fillStyle = val === 1 ? '#f5c84c' : '#ff5c8a';
          g.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);
          g.fillStyle = val === 1 ? '#fff3b8' : '#ffb8cc';
          g.fillRect(cx - rad + 4, cy - rad + 4, rad * 2 - 8, 6);
          if (winKey.has(r + ',' + c)) {
            g.strokeStyle = '#ffffff';
            g.lineWidth = 4;
            g.strokeRect(cx - rad - 2, cy - rad - 2, rad * 2 + 4, rad * 2 + 4);
          }
        }
      }
    }

    // Ficha caindo a 60 FPS
    if (c4DropAnim) {
      const cx = c4DropAnim.col * cell + cell / 2;
      const cy = c4DropAnim.y * cell + cell / 2;
      const rad = cell * 0.37;
      g.fillStyle = c4DropAnim.player === 1 ? '#f5c84c' : '#ff5c8a';
      g.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);
      g.fillStyle = c4DropAnim.player === 1 ? '#fff3b8' : '#ffb8cc';
      g.fillRect(cx - rad + 4, cy - rad + 4, rad * 2 - 8, 6);
    }

    // Grade frontal 16-bit
    g.strokeStyle = '#090e20';
    g.lineWidth = 3;
    for (let c = 1; c < C4_COLS; c++) {
      g.beginPath();
      g.moveTo(c * cell, 0);
      g.lineTo(c * cell, H);
      g.stroke();
    }
  }

  function drawTicTacToeBoard() {
    const W = canvas.width;
    const cell = W / 3;
    const st = ttt.getState();
    const winSet = new Set(st.winLine);

    g.fillStyle = '#121936';
    g.fillRect(0, 0, W, W);

    for (let i = 0; i < 9; i++) {
      const r = Math.floor(i / 3);
      const c = i % 3;
      const x = c * cell;
      const y = r * cell;
      g.fillStyle = winSet.has(i) ? '#2b3d6e' : '#182247';
      g.fillRect(x + 6, y + 6, cell - 12, cell - 12);
      g.strokeStyle = winSet.has(i) ? '#f5c84c' : '#354882';
      g.lineWidth = 3;
      g.strokeRect(x + 6, y + 6, cell - 12, cell - 12);

      const mark = st.board[i];
      if (mark === 'X') {
        g.strokeStyle = '#68e1fd';
        g.lineWidth = 14;
        g.beginPath();
        g.moveTo(x + 36, y + 36);
        g.lineTo(x + cell - 36, y + cell - 36);
        g.moveTo(x + cell - 36, y + 36);
        g.lineTo(x + 36, y + cell - 36);
        g.stroke();
      } else if (mark === 'O') {
        g.strokeStyle = '#ff6b9d';
        g.lineWidth = 14;
        g.strokeRect(x + 38, y + 38, cell - 76, cell - 76);
      }
    }
  }

  function drawPongBoard() {
    const W = canvas.width;
    const H = canvas.height;
    const sx = W / 1000;
    const sy = H / 1000;

    g.fillStyle = pong.flash > 0 ? '#18274d' : '#0a1026';
    g.fillRect(0, 0, W, H);

    // Linha central pixelada
    g.fillStyle = '#2d3f75';
    for (let y = 10; y < H; y += 22) g.fillRect(W / 2 - 3, y, 6, 12);

    // Placar gigante retrô no fundo
    g.fillStyle = 'rgba(245, 200, 76, 0.24)';
    g.font = 'bold 54px monospace';
    g.textAlign = 'center';
    g.fillText(String(pong.s1), W * 0.28, 72);
    g.fillText(String(pong.s2), W * 0.72, 72);
    g.textAlign = 'start';

    // Trilha da bola
    for (let i = 0; i < pong.trail.length; i++) {
      const [tx, ty] = pong.trail[i];
      const alpha = ((i + 1) / (pong.trail.length + 1)) * 0.45;
      g.fillStyle = `rgba(104, 225, 253, ${alpha.toFixed(2)})`;
      g.fillRect(tx * sx - 6, ty * sy - 6, 12, 12);
    }

    // Raquete esquerda (P1)
    const pH = PONG_PAD_H * sy;
    g.fillStyle = localSide === 0 ? '#f5c84c' : '#68e1fd';
    g.fillRect(46 * sx, pong.p1 * sy - pH / 2, 16, pH);
    g.strokeStyle = '#070a14';
    g.lineWidth = 2;
    g.strokeRect(46 * sx, pong.p1 * sy - pH / 2, 16, pH);

    // Raquete direita (P2)
    g.fillStyle = localSide === 1 ? '#f5c84c' : '#ff6b9d';
    g.fillRect(938 * sx, pong.p2 * sy - pH / 2, 16, pH);
    g.strokeRect(938 * sx, pong.p2 * sy - pH / 2, 16, pH);

    // Bola
    g.fillStyle = '#ffffff';
    g.fillRect(pong.bx * sx - 8, pong.by * sy - 8, 16, 16);
    g.strokeStyle = '#68e1fd';
    g.lineWidth = 2;
    g.strokeRect(pong.bx * sx - 8, pong.by * sy - 8, 16, 16);
  }

  function render() {
    if (!g) return;
    if (activeGame === 'chess') drawChessBoard();
    else if (activeGame === 'checkers') drawCheckersBoard();
    else if (activeGame === 'connect4') drawConnect4Board();
    else if (activeGame === 'ttt') drawTicTacToeBoard();
    else if (activeGame === 'pong') drawPongBoard();
  }

  // ---------- Loop 60 FPS (somente quando diálogo aberto e jogo precisa!) ----------

  function loopFrame(now) {
    rafId = 0;
    if (!needsRaf()) return;
    const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameAt) / 1000));
    lastFrameAt = now;

    if (activeGame === 'connect4' && c4DropAnim) {
      c4DropAnim.vy += 36 * dt;
      c4DropAnim.y += c4DropAnim.vy * dt;
      if (c4DropAnim.y >= c4DropAnim.targetRow) {
        c4DropAnim.y = c4DropAnim.targetRow;
        if (Math.abs(c4DropAnim.vy) > 4.5) {
          c4DropAnim.vy = -c4DropAnim.vy * 0.28;
        } else {
          c4DropAnim = null;
        }
      }
      render();
      ensureRaf();
      return;
    }

    if (activeGame === 'pong') {
      const beforeWin = Boolean(pong.winner);
      const padSpeed = 760 * dt;
      const deltaY = (pongKeys.down ? padSpeed : 0) - (pongKeys.up ? padSpeed : 0);
      if (deltaY !== 0) {
        if (localSide === 0) pong.p1 = Math.max(PONG_PAD_HALF, Math.min(1000 - PONG_PAD_HALF, pong.p1 + deltaY));
        else pong.p2 = Math.max(PONG_PAD_HALF, Math.min(1000 - PONG_PAD_HALF, pong.p2 + deltaY));
      }

      if (opponentMode === 'kami') {
        stepPong(pong, dt, { aiRight: true, difficulty });
      } else if (p2pActive) {
        if (localSide === 0) {
          // Host simula autoritativamente e sincroniza <= 20 Hz
          stepPong(pong, dt, { aiRight: false });
          if (now - lastPongSendAt >= 50) {
            lastPongSendAt = now;
            sendPacket({
              op: 'pong-state',
              matchId,
              seq: Math.min(1000000, pong.seq),
              bx: Math.max(0, Math.min(1000, Math.round(pong.bx))),
              by: Math.max(0, Math.min(1000, Math.round(pong.by))),
              vx: Math.max(-2000, Math.min(2000, Math.round(pong.vx))),
              vy: Math.max(-2000, Math.min(2000, Math.round(pong.vy))),
              p1: Math.max(0, Math.min(1000, Math.round(pong.p1))),
              p2: Math.max(0, Math.min(1000, Math.round(pong.p2))),
              s1: Math.min(21, pong.s1),
              s2: Math.min(21, pong.s2),
              winner: pong.winner,
            }, p2pPeerId || undefined);
          }
        } else {
          // Convidado faz predição leve da bola local e envia posição da raquete <= 20 Hz
          pong.bx = Math.max(0, Math.min(1000, pong.bx + pong.vx * dt));
          pong.by = Math.max(20, Math.min(980, pong.by + pong.vy * dt));
          const roundedY = Math.max(0, Math.min(1000, Math.round(pong.p2)));
          if (now - lastPongSendAt >= 50 && Math.abs(roundedY - lastPongInputY) >= 4) {
            lastPongSendAt = now;
            lastPongInputY = roundedY;
            sendPacket({ op: 'pong-input', matchId, y: roundedY }, p2pPeerId || undefined);
          }
        }
      }

      if (pong.winner && !beforeWin) {
        recordResultIfEnded(false);
      } else {
        updateHud();
      }
      render();
      ensureRaf();
    }
  }

  // ---------- Interação de toque / mouse / teclado ----------

  function canvasPoint(e) {
    const rect = canvas.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / Math.max(1, rect.width)) * canvas.width;
    const y = ((e.clientY - rect.top) / Math.max(1, rect.height)) * canvas.height;
    return { x, y };
  }

  function updatePongPaddleFromPointer(e) {
    const { y } = canvasPoint(e);
    const norm = Math.max(PONG_PAD_HALF, Math.min(1000 - PONG_PAD_HALF, (y / canvas.height) * 1000));
    if (localSide === 0) pong.p1 = norm;
    else pong.p2 = norm;
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (!dialog.open) return;
    if (activeGame === 'pong') {
      e.preventDefault();
      pongPointerActive = true;
      updatePongPaddleFromPointer(e);
      try { canvas.setPointerCapture(e.pointerId); } catch {}
      render();
      return;
    }

    const { x, y } = canvasPoint(e);

    if (activeGame === 'chess') {
      if (!isMyTurn()) return;
      const cell = canvas.width / 8;
      const vc = Math.max(0, Math.min(7, Math.floor(x / cell)));
      const vr = Math.max(0, Math.min(7, Math.floor(y / cell)));
      const flip = localSide === 1;
      const sq = (flip ? 7 - vr : vr) * 8 + (flip ? 7 - vc : vc);
      const st = chess.getState();
      if (selectedSq >= 0 && commitLocalMove(selectedSq, sq, 'q')) return;
      const myColor = localSide === 0 ? 'w' : 'b';
      if (st.board[sq] && st.board[sq][0] === myColor) {
        selectedSq = sq === selectedSq ? -1 : sq;
      } else {
        selectedSq = -1;
      }
      render();
      return;
    }

    if (activeGame === 'checkers') {
      if (!isMyTurn()) return;
      const cell = canvas.width / 8;
      const vc = Math.max(0, Math.min(7, Math.floor(x / cell)));
      const vr = Math.max(0, Math.min(7, Math.floor(y / cell)));
      const flip = localSide === 1;
      const sq = (flip ? 7 - vr : vr) * 8 + (flip ? 7 - vc : vc);
      const st = checkers.getState();
      if (selectedSq >= 0 && commitLocalMove(selectedSq, sq)) return;
      const myColor = localSide === 0 ? 'r' : 'b';
      if (checkersOwner(st.board[sq]) === myColor) {
        if (st.chainFrom >= 0 && sq !== st.chainFrom) selectedSq = st.chainFrom;
        else selectedSq = sq === selectedSq ? -1 : sq;
      } else {
        selectedSq = st.chainFrom >= 0 ? st.chainFrom : -1;
      }
      render();
      return;
    }

    if (activeGame === 'connect4') {
      if (!isMyTurn()) return;
      const col = Math.max(0, Math.min(C4_COLS - 1, Math.floor(x / (canvas.width / C4_COLS))));
      commitLocalMove(-1, col);
      return;
    }

    if (activeGame === 'ttt') {
      if (!isMyTurn()) return;
      const cell = canvas.width / 3;
      const c = Math.max(0, Math.min(2, Math.floor(x / cell)));
      const r = Math.max(0, Math.min(2, Math.floor(y / cell)));
      commitLocalMove(-1, r * 3 + c);
    }
  }, { signal });

  canvas.addEventListener('pointermove', (e) => {
    if (!dialog.open) return;
    if (activeGame === 'pong' && (pongPointerActive || e.pointerType === 'mouse')) {
      updatePongPaddleFromPointer(e);
      return;
    }
    if (activeGame === 'connect4' && e.pointerType === 'mouse') {
      const { x } = canvasPoint(e);
      const col = Math.max(0, Math.min(C4_COLS - 1, Math.floor(x / (canvas.width / C4_COLS))));
      if (col !== c4HoverCol) {
        c4HoverCol = col;
        render();
      }
    }
  }, { signal });

  const endPongPtr = () => { pongPointerActive = false; };
  canvas.addEventListener('pointerup', endPongPtr, { signal });
  canvas.addEventListener('pointercancel', endPongPtr, { signal });
  canvas.addEventListener('pointerleave', () => {
    if (c4HoverCol !== -1) { c4HoverCol = -1; if (activeGame === 'connect4') render(); }
  }, { signal });

  dialog.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') {
      dialog.close();
      return;
    }
    if (activeGame === 'pong') {
      if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') { pongKeys.up = true; e.preventDefault(); }
      if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') { pongKeys.down = true; e.preventDefault(); }
    }
  }, { signal });

  dialog.addEventListener('keyup', (e) => {
    if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') pongKeys.up = false;
    if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') pongKeys.down = false;
  }, { signal });

  // ---------- Controles da barra superior ----------

  function selectGame(gameId, { broadcastIfP2p = false } = {}) {
    activeGame = resolveArcadeGameId(gameId);
    resetActiveEngine({ newId: true, side: 0 });
    setKamiSpeech(pickLine('start'));
    if (broadcastIfP2p && opponentMode === 'p2p' && p2pActive) {
      sendPacket({ op: 'start', matchId, game: activeGame, hostSide: 0 }, p2pPeerId || undefined);
    }
  }

  for (const [id, b] of tabButtons) {
    b.addEventListener('click', () => selectGame(id, { broadcastIfP2p: true }), { signal });
  }

  btnVsKami.addEventListener('click', () => {
    if (opponentMode === 'p2p' && p2pActive) {
      sendPacket({ op: 'close', matchId }, p2pPeerId || undefined);
    }
    opponentMode = 'kami';
    p2pActive = false;
    p2pPeerId = null;
    sessionScore.me = 0;
    sessionScore.opp = 0;
    resetActiveEngine({ newId: true, side: 0 });
    setKamiSpeech(pickLine('start'));
  }, { signal });

  btnVsRoom.addEventListener('click', () => {
    opponentMode = 'p2p';
    sessionScore.me = 0;
    sessionScore.opp = 0;
    resetActiveEngine({ newId: true, side: 0 });
    setKamiSpeech(pickLine('p2pWait'));
  }, { signal });

  for (const [id, b] of diffButtons) {
    b.addEventListener('click', () => {
      difficulty = id;
      updateHud();
      setKamiSpeech(
        id === 'mestre' ? 'Modo Mestre ativado! Sem moleza agora!'
          : id === 'esperto' ? 'Modo Esperto! Duelo equilibrado!'
            : 'Modo Casual! Vamos curtir sem pressa!'
      );
    }, { signal });
  }

  challengeBtn.addEventListener('click', () => {
    const others = getRoomOpponents();
    if (!others.length) {
      ctx.notify?.('Convide um amigo para a sala ou jogue no modo Kami!');
      return;
    }
    opponentMode = 'p2p';
    p2pPeerId = others[0].id;
    p2pPeerName = cleanName(others[0].name);
    p2pActive = true;
    resetActiveEngine({ newId: true, side: 0 });
    sendPacket({ op: 'start', matchId, game: activeGame, hostSide: 0 });
    setKamiSpeech(`Desafio de ${ARCADE_GAME_META.find((m) => m.id === activeGame)?.label || activeGame} enviado para ${p2pPeerName}!`);
  }, { signal });

  rematchBtn.addEventListener('click', () => {
    if (opponentMode === 'p2p' && p2pActive) {
      const nextSide = localSide === 0 ? 1 : 0;
      const prevId = matchId;
      resetActiveEngine({ newId: true, side: nextSide });
      // Envia rematch usando o novo matchId? Melhor manter matchId atual no rematch para ambos sincronizarem!
      matchId = prevId;
      awardedMatches.delete(matchId);
      sendPacket({ op: 'rematch', matchId, game: activeGame, swap: true }, p2pPeerId || undefined);
      setKamiSpeech('Revanche iniciada com lados invertidos!');
      return;
    }
    resetActiveEngine({ newId: true, side: 0 });
    setKamiSpeech('Revanche! Quero ver agora!');
  }, { signal });

  // ---------- Recepção P2P do tópico "miniarcade" ----------

  function acceptPendingInvite() {
    if (!pendingInvite) return;
    const inv = pendingInvite;
    pendingInvite = null;
    inviteBanner.hidden = true;
    opponentMode = 'p2p';
    p2pPeerId = inv.peerId;
    p2pPeerName = inv.peerName;
    p2pActive = true;
    activeGame = inv.game;
    matchId = inv.matchId;
    resetActiveEngine({ newId: false, side: inv.hostSide === 0 ? 1 : 0 });
    if (!dialog.open) dialog.showModal();
    setKamiSpeech(`Duelo P2P com ${p2pPeerName} valendo!`);
    ensureRaf();
  }

  inviteBanner.addEventListener('click', acceptPendingInvite, { signal });

  function receive(peer, payload) {
    if (destroyed || !peer?.id || !validMiniArcadePacket(payload)) return false;
    const found = (ctx.getParticipants?.() || []).find((p) => p.id === peer.id);
    const peerName = cleanName(found?.name || peer.name);

    if (payload.op === 'start') {
      if (dialog.open) {
        opponentMode = 'p2p';
        p2pPeerId = peer.id;
        p2pPeerName = peerName;
        p2pActive = true;
        activeGame = payload.game;
        matchId = payload.matchId;
        resetActiveEngine({ newId: false, side: payload.hostSide === 0 ? 1 : 0 });
        setKamiSpeech(`${peerName} iniciou ${ARCADE_GAME_META.find((m) => m.id === activeGame)?.label || activeGame}!`);
        return true;
      }
      pendingInvite = { peerId: peer.id, peerName, matchId: payload.matchId, game: payload.game, hostSide: payload.hostSide };
      const label = ARCADE_GAME_META.find((m) => m.id === payload.game)?.short || payload.game;
      inviteBanner.textContent = `🕹️ ${peerName} te desafiou em ${label} — Toque para jogar!`;
      inviteBanner.hidden = false;
      ctx.notify?.(`${peerName} te desafiou no Mini-Arcade (${label})!`);
      return true;
    }

    if (payload.op === 'close') {
      if (pendingInvite?.matchId === payload.matchId) {
        pendingInvite = null;
        inviteBanner.hidden = true;
      }
      if (p2pActive && matchId === payload.matchId) {
        p2pActive = false;
        setKamiSpeech(`${peerName} saiu da partida.`);
        updateHud();
      }
      return true;
    }

    if (payload.matchId !== matchId) return false;

    if (payload.op === 'rematch') {
      p2pPeerId = peer.id;
      p2pPeerName = peerName;
      p2pActive = true;
      activeGame = payload.game;
      const nextSide = payload.swap ? (localSide === 0 ? 1 : 0) : localSide;
      awardedMatches.delete(matchId);
      resetActiveEngine({ newId: false, side: nextSide });
      setKamiSpeech(`${peerName} pediu revanche!`);
      return true;
    }

    if (payload.op === 'move' && payload.game === activeGame) {
      if (payload.seq <= moveSeq) return false;
      moveSeq = payload.seq;
      if (activeGame === 'chess') {
        const before = Boolean(chess.getState().winner);
        const res = chess.makeMove(payload.from, payload.to, payload.extra || 'q');
        if (res) {
          recordResultIfEnded(before);
          updateHud();
          render();
          return true;
        }
      } else if (activeGame === 'checkers') {
        const before = Boolean(checkers.getState().winner);
        const res = checkers.makeMove(payload.from, payload.to);
        if (res) {
          recordResultIfEnded(before);
          updateHud();
          render();
          return true;
        }
      } else if (activeGame === 'connect4') {
        const before = Boolean(connect4.getState().winner);
        const res = connect4.drop(payload.to);
        if (res) {
          c4DropAnim = { col: res.col, targetRow: res.row, y: -0.8, vy: 0, player: res.player };
          recordResultIfEnded(before);
          updateHud();
          render();
          ensureRaf();
          return true;
        }
      } else if (activeGame === 'ttt') {
        const before = Boolean(ttt.getState().winner);
        const res = ttt.play(payload.to);
        if (res) {
          recordResultIfEnded(before);
          updateHud();
          render();
          return true;
        }
      }
      return false;
    }

    if (payload.op === 'pong-input' && activeGame === 'pong' && localSide === 0) {
      pong.p2 = Math.max(PONG_PAD_HALF, Math.min(1000 - PONG_PAD_HALF, payload.y));
      return true;
    }

    if (payload.op === 'pong-state' && activeGame === 'pong' && localSide === 1) {
      const beforeWin = Boolean(pong.winner);
      pong.seq = payload.seq;
      pong.bx = payload.bx;
      pong.by = payload.by;
      pong.vx = payload.vx;
      pong.vy = payload.vy;
      pong.p1 = payload.p1;
      pong.s1 = payload.s1;
      pong.s2 = payload.s2;
      pong.winner = payload.winner;
      if (pong.winner && !beforeWin) recordResultIfEnded(false);
      updateHud();
      render();
      return true;
    }

    return false;
  }

  // ---------- Ciclo de vida do diálogo ----------

  function open(gameId) {
    if (destroyed) return;
    if (ctx.isInputCaptured?.()) {
      ctx.notify?.('Solte o controle remoto para abrir o Mini-Arcade.');
      return;
    }
    ctx.closeToolbar?.();
    if (pendingInvite && (!gameId || resolveArcadeGameId(gameId) === pendingInvite.game)) {
      acceptPendingInvite();
      return;
    }
    if (gameId) {
      activeGame = resolveArcadeGameId(gameId);
      resetActiveEngine({ newId: true, side: 0 });
    } else {
      syncCanvasDimensions();
      updateHud();
      render();
    }
    if (!dialog.open) dialog.showModal();
    ensureRaf();
  }

  closeBtn.addEventListener('click', () => dialog.close(), { signal });
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) dialog.close();
  }, { signal });
  dialog.addEventListener('close', () => {
    stopLoops();
    if (opponentMode === 'p2p' && p2pActive) {
      sendPacket({ op: 'close', matchId }, p2pPeerId || undefined);
      p2pActive = false;
    }
  }, { signal });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopLoops();
    else if (dialog.open) ensureRaf();
  }, { signal });

  openBtn.addEventListener('click', () => open(), { signal });

  function refresh() {
    if (destroyed) return;
    if (p2pActive && p2pPeerId && !getRoomOpponents().some((p) => p.id === p2pPeerId)) {
      p2pActive = false;
      p2pPeerId = null;
      setKamiSpeech('Seu oponente desconectou da sala.');
    }
    if (dialog.open) updateHud();
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    stopLoops();
    abort.abort();
    if (dialog.open) dialog.close();
    dialog.remove();
    openBtn.remove();
    inviteBanner.remove();
  }

  signal.addEventListener('abort', () => stopLoops(), { once: true });

  return { open, receive, refresh, destroy };
}
