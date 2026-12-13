// Bingo da Sessão. Só o dono da sala decide o sorteio, as marcas e as vitórias.
// A rede nunca fornece fichas, nomes de vencedores, HTML ou a identidade do remetente.
const GENRES = {
  'Terror': 'Foi só o vento|Lanterna falha|Porta abre sozinha|Fujam pro porão!|Sombra no espelho|Sem sinal|Gato inocente|Piso range|Vamos nos separar|Banho interrompido|Corre e tropeça|Câmera de segurança|Suspeito de capuz|Passos no andar de cima|Luz do corredor pisca|Susto musical',
  'Ação': 'Explosão ao fundo|Óculos escuros|Perseguição de carro|Plano B|Salto impossível|Vidro estilhaça|Alguém grita “Agora!”|Aterrissagem de herói|Contra o relógio|Freada dramática|Traição|Troca de veículo|Mapa na mesa|Frase de efeito|Câmera lenta|Vilão faz discurso',
  'Comédia': 'Silêncio constrangedor|Porta errada|Todo mundo fala junto|Disfarce péssimo|Objeto voando|Mentira desanda|Alguém dança|Brinde desastroso|Culparam o cachorro|Filhote rouba a cena|Nome trocado|Cospe a bebida|Piada que volta|Só piora|Flagrante|Abraço sem jeito',
  'Anime': 'Nome do golpe|Passado triste|Novo rival|Protagonista faminto|Amizade salva|Olhos brilhando|Flashback|Promessa antiga|Professor misterioso|Sorriso suspeito|Poder oculto|Cabelo ao vento|Rival vira amigo|Pausa para comer|Aura colorida|Grito de vitória',
  'Co-op caótico': 'Foi sem querer|Caiu do mapa|Era o tutorial|Culparam o lag|Esqueceram de salvar|Quase sem vida|Eu distraio|Resgate no susto|De novo?!|Perdidos no mapa|Pegaram o item errado|Alguém comemora cedo|Vitória no improviso|Revanche|No último segundo|Missão sincronizada',
};
const plain = (s, max) => typeof s === 'string' && s.trim() && [...s].length <= max
  && !/[<>\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(s);
const number = (v, max) => Number.isSafeInteger(v) && v >= 0 && v <= max;
const isPlayer = id => typeof id === 'string' && /^[\w-]{1,64}$/.test(id);
const validCells = (size, cells) => [3, 4].includes(size) && Array.isArray(cells)
  && cells.length === size * size && cells.every(s => plain(s, 45))
  && new Set(cells.map(s => s.trim().toLowerCase())).size === cells.length;

function random32() {
  return crypto.getRandomValues(new Uint32Array(1))[0];
}
const newId = () => [...crypto.getRandomValues(new Uint8Array(16))]
  .map(n => n.toString(16).padStart(2, '0')).join('');

// Fisher-Yates determinístico. O mesmo índice identifica a mesma casa nos dois clientes.
function permute(values, seed) {
  const result = values.slice();
  if (seed) for (let i = result.length - 1; i > 0; i--) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const j = Math.floor((seed / 4294967296) * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

export function localBingo({genre, title, size, seed}) {
  let key = seed;
  for (const c of title) key = Math.imul(key ^ c.codePointAt(0), 16777619) >>> 0;
  const pool = Object.hasOwn(GENRES, genre) ? GENRES[genre] : GENRES['Ação'];
  return permute(pool.split('|'), key).slice(0, size ** 2);
}

export function bingoWins(size, mask) {
  if (![3, 4].includes(size) || !number(mask, 2 ** (size * size) - 1)) return 0;
  if (mask === 2 ** (size * size) - 1) return 3;
  const hit = index => (mask & (1 << index)) !== 0;
  const indices = Array.from({length:size}, (_, i) => i);
  const line = fn => indices.every(i => hit(fn(i)));
  if (line(i => i * size + i) || line(i => (i + 1) * (size - 1))) return 1;
  return indices.some(j => line(i => j * size + i) || line(i => i * size + j)) ? 1 : 0;
}

export function validBingo(p, size = 4) {
  if (!p || typeof p !== 'object' || Array.isArray(p) || typeof p.id !== 'string'
      || !/^[\da-f]{32}$/.test(p.id)) return false;
  const exact = keys => keys.length + 2 === Object.keys(p).length
    && ['id', 'op', ...keys].every(k => Object.hasOwn(p,k));
  switch (p.op) {
    case 'mark': return exact(['index','on']) && number(p.index, size ** 2 - 1) && typeof p.on === 'boolean';
    case 'order': return exact(['shuffle']) && typeof p.shuffle === 'boolean';
    case 'win': return exact(['player','kind']) && isPlayer(p.player) && ['line','full'].includes(p.kind);
    case 'board':
    case 'state': {
      const keys = ['seed','mask','wins','locked'];
      if (p.op === 'board') {
        if (!plain(p.title,120) || !validCells(p.size,p.cells)) return false;
        keys.push('title','size','cells');
        size = p.size;
      }
      return exact(keys) && number(p.seed,0xffffffff) && number(p.mask, 2 ** (size * size) - 1)
        && [0,1,3].includes(p.wins) && typeof p.locked === 'boolean' && (p.locked || !p.mask && !p.wins)
        && (bingoWins(size, p.mask) & ~p.wins) === 0;
    }
    default: return false;
  }
}

function blank() {
  return {seed:0,mask:0,wins:0,locked:false};
}

// O host envia a cartela apenas no início e em reconexões. Cada alteração
// responde com o estado privado pequeno. Sem polling e sem retransmissão HID.
export function createBingoSession(ctx) {
  let board = null;
  let mine = blank();
  let room = null;
  let generation = 0;
  let requested = 0;
  const players = new Map();
  const announced = new Set();
  const limits = new Map();
  const localID = () => ctx.getClient()?.localPeerId;
  const hostID = () => ctx.getClient()?.roomOwnerPeerId;
  const active = () => ctx.getClient()?.roomCode || '';
  const send = (payload, to) => ctx.send(payload, to);
  const update = () => ctx.changed?.(board, mine);
  function clear() {
    generation++;
    room = active();
    board = null;
    requested = 0;
    mine = blank();
    players.clear();
    announced.clear();
    limits.clear();
    update();
  }
  function refresh() {
    if (room !== active()) clear();
  }
  function player(id) {
    if (!isPlayer(id)) return;
    if (!players.has(id) && players.size < 64) players.set(id, blank());
    return players.get(id);
  }
  function sync(peerId) {
    refresh();
    if (!ctx.isHost() || !board) return;
    const state = player(peerId);
    if (state) send({op:'board', ...board, ...state},peerId);
  }
  function showWin(win) {
    const key = win.player + ':' + win.kind;
    if (announced.has(key) || announced.size >= 128) return;
    announced.add(key);
    const local = win.player === localID();
    const name = ctx.getParticipants().find(p => p.id === win.player)?.name;
    const who = local ? 'Você' : plain(name,64) ? name : 'Alguém da sala';
    const complete = win.kind === 'full';
    ctx.announce('Bingo! ' + who + ' fechou ' + (complete ? 'a cartela inteira!' : 'uma linha!'));
    ctx.celebrate?.();
  }
  function apply(next) {
    if ((next.wins & mine.wins) !== mine.wins || (mine.locked && (!next.locked || next.seed !== mine.seed))) return;
    // Restaurar uma cartela ou receber um placar sem as próprias marcas
    // nunca concede fichas. As chaves são idempotentes também na carteira.
    const earned = ctx.isHost() ? next.wins : bingoWins(board.size, requested & next.mask);
    const gained = next.op === 'board' ? 0 : next.wins & ~mine.wins & earned;
    const {seed,mask,wins,locked} = next;
    mine = {seed,mask,wins,locked};
    update();
    for (const [bit, kind] of [[1, 'line'], [2, 'full']]) {
      if (gained & bit) ctx.award('bingo:' + board.id + ':' + kind);
    }
  }
  function hostAction(sender, p) {
    const current = player(sender);
    if (!current) return false;
    const state = {...current};
    if (p.op === 'order') {
      if (state.locked || Boolean(state.seed) === p.shuffle) return false;
      state.seed = p.shuffle ? random32() || 1 : 0;
    } else if (p.op === 'mark') {
      const bit = 1 << p.index;
      if (Boolean(state.mask & bit) === p.on) return false;
      state.mask ^= bit;
      state.locked = true;
      state.wins |= bingoWins(board.size,state.mask);
    } else return false;
    players.set(sender,state);
    if (sender === localID()) apply(state);
    else send({op:'state',id:board.id,...state},sender);
    const gained = state.wins & ~current.wins;
    if (gained) {
      const win = {op:'win',id:board.id,player:sender,kind:gained & 2 ? 'full' : 'line'};
      send(win);
      showWin(win);
    }
    return true;
  }
  function receive(peer,p) {
    refresh();
    if (!room || !isPlayer(peer?.id) || !validBingo(p,board?.size)) return false;
    if (ctx.isHost()) {
      if (!board || board.id !== p.id || peer.id === localID() || !['order','mark'].includes(p.op)) return false;
      // Suficiente para toques consecutivos. O canal também impõe seu teto global.
      const now = performance.now();
      const times = (limits.get(peer.id) || []).filter(t => now - t < 1000);
      if (times.length >= 12 || (!limits.has(peer.id) && limits.size >= 64)) return false;
      limits.set(peer.id,[...times,now]);
      return hostAction(peer.id,p);
    }
    if (peer.id !== hostID()) return false;
    if (p.op === 'board') {
      if (board?.id !== p.id) {
        mine = blank();
        requested = 0;
        announced.clear();
        const {id,title,cells,size} = p;
        board = {id,title,cells:cells.slice(),size};
      }
      apply(p);
      return true;
    }
    if (!board || board.id !== p.id) return false;
    if (p.op === 'state') apply(p);
    else if (p.op === 'win') showWin(p);
    else return false;
    return true;
  }
  function action(fields) {
    refresh();
    if (!board || !room || !['order','mark'].includes(fields?.op)) return false;
    const p = {...fields,id:board.id};
    if (!validBingo(p, board.size)) return false;
    if (ctx.isHost()) return hostAction(localID(),p);
    if (!hostID()) return false;
    const previous = requested;
    if (p.op === 'mark') {
      const bit = 1 << p.index;
      requested = p.on ? requested | bit : requested & ~bit;
    }
    if (send(p,hostID())) return true;
    requested = previous;
    return false;
  }
  async function create({title, genre, size}, signal) {
    refresh();
    if (!ctx.isHost() || !room || !isPlayer(localID()) || !plain(title,120) ||
        !Object.hasOwn(GENRES,genre) || ![3,4].includes(size)) return false;
    const ticket = ++generation;
    const q = {tool:'bingo', title:title.trim(), genre,size, seed:random32(), theme:ctx.getTheme()};
    let cells;
    try {
      const response = await fetch('/api/kami-ai/studio', {
        method:'POST', headers:{'Content-Type':'application/json','X-Kami-Local':'1'},
        body:JSON.stringify(q), signal,
      });
      if (response.ok) {
        const {result}=await response.json();
        if (result && Object.keys(result).length === 1 && validCells(size,result.cells)) cells = result.cells;
      }
    } catch { /* sem conexão com o daemon */ }
    if (!ctx.isHost() || generation !== ticket || room !== active() || signal?.aborted) return false;
    clear();
    board = {title:q.title,cells:cells || localBingo(q),size,id:newId()};
    players.set(localID(),mine);
    update();
    const ids = ctx.getClient().peers?.keys?.() || ctx.getParticipants().map(p => p.id);
    for (const id of ids) if (id !== localID()) sync(id);
    return true;
  }
  return {create,sync,receive,refresh,action,clear};
}

function element(tag,id,text) {
  const node = document.createElement(tag);
  if (id) node.id = 'kb-' + id;
  if (text) node.textContent = text;
  return node;
}
function button(id, text, listener) {
  const b = element('button',id,text);
  b.type = 'button';
  b.addEventListener('click',listener);
  return b;
}

export function mountBingo(ctx) {
  const toggle = button('toggle','Bingo',() => setOpen(panel.hidden));
  toggle.setAttribute('aria-expanded','false');
  toggle.setAttribute('aria-controls','kb-panel');
  toggle.title = 'Bingo da Sessão';
  const panel = element('section','panel');
  panel.hidden = true;
  panel.setAttribute('aria-label','Bingo da Sessão');
  const head = element('header','head');
  const heading = element('strong',null,'Bingo da Sessão');
  const close = button('close','Recolher',() => setOpen(false));
  head.append(heading,close);
  const content = element('div','body');
  panel.append(head,content);
  panel.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      setOpen(false);
    }
  });
  ctx.toolbar.append(toggle);
  (ctx.side || ctx.toolbar).append(panel);
  let board, state, cells = [], formMode = false, rendered = '', controller;
  let confetti, timer, destroyed = false, lastHost;
  function endFx() {
    clearTimeout(timer);
    confetti?.remove();
    confetti = null;
  }
  function celebrate() {
    if (ctx.isEco() || document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    endFx();
    confetti = element('div',null);
    confetti.className = 'kb-confetti';
    confetti.setAttribute('aria-hidden','true');
    for (let i = 0; i < 18; i++) {
      const piece = element('i');
      piece.style.left = (5 + (i * 37) % 90) + '%';
      piece.style.animationDelay = (i % 7) * 65 + 'ms';
      confetti.append(piece);
    }
    ctx.stage.append(confetti);
    timer = setTimeout(endFx, 1600);
  }
  const session = createBingoSession({...ctx,celebrate,changed(next,mine) {
    if (destroyed) return;
    const changed = board?.id !== next?.id;
    board = next;
    state = mine;
    if (changed || !next) {
      formMode = false;
      rendered = '';
      toggle.dataset.ready = String(!!board);
      toggle.title = board ? 'Bingo de ' + board.title : 'Bingo da Sessão';
    }
    if (!panel.hidden) render();
  }});
  function setOpen(open) {
    panel.hidden = !open;
    toggle.setAttribute('aria-expanded',String(open));
    if (open) {
      ctx.closeToolbar?.();
      session.refresh();
      render();
    }
  }
  function setup() {
    const form = element('form','setup');
    function field(id,label,options) {
      const wrapper = element('label',null,label);
      const input = element(options ? 'select' : 'input',id);
      if (options) for (const [value,text] of options) {
        const option = element('option',null,text);
        option.value = value;
        input.append(option);
      }
      wrapper.append(input);
      form.append(wrapper);
      return input;
    }
    const title = field('title','Filme, série ou jogo');
    const initial = String(ctx.getTitle() || '').trim();
    title.value = plain(initial,120) && !/[\\\/]/.test(initial) ? initial : '';
    title.placeholder = 'Título da sessão';
    title.required = true;
    title.maxLength = 120;
    const genre = field('genre','Gênero',Object.keys(GENRES).map(g => [g,g]));
    genre.value = ctx.getTheme() === 'terror' ? 'Terror' : 'Ação';
    const size = field('size','Grade',[[3,'3 × 3'],[4,'4 × 4']]);
    const create = element('button','create','Criar cartela');
    create.type = 'submit';
    const note = element('small',null, 'O provedor de IA habilitado recebe título e gênero. A sala recebe o título e as casas.');
    form.append(note);
    if (board) {
      form.append(element('small',null,'A nova cartela substituirá a atual para todos.'));
      form.append(button('cancel','Voltar', () => {
        controller?.abort();
        formMode = false;
        render();
      }));
    }
    form.append(create);
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (controller || !ctx.isHost()) return;
      if (!plain(title.value,120)) {
        note.textContent = 'Digite um título válido, sem sinais de maior ou menor.';
        title.focus();
        return;
      }
      create.disabled = true;
      create.textContent = 'Preparando…';
      controller = new AbortController();
      const ok = await session.create({title:title.value,genre:genre.value,size:Number(size.value)}, controller.signal);
      controller = null;
      if (!ok && !destroyed) {
        create.disabled = false;
        create.textContent = 'Criar cartela';
        note.textContent = 'Confira a conexão com a sala e tente novamente.';
      }
    });
    content.replaceChildren(form);
  }
  function submit(action) {
    if (!session.action(action)) ctx.notify('Aguarde a conexão com a sala para jogar.');
  }
  function drawBoard() {
    const grid = element('div','grid');
    grid.style.setProperty('--kb-size',String(board.size));
    grid.dataset.size = String(board.size);
    cells = board.cells.map((_,index) => {
      const b = button(null, '', () => {
        submit({op:'mark',index,on:!(state.mask & (1 << index))});
      });
      b.className = 'kb-cell';
      b.dataset.index = String(index);
      grid.append(b);
      return b;
    });
    const status = element('div','status');
    status.setAttribute('aria-live','polite');
    status.append(element('span','progress'),element('strong','win'));
    const actions = element('div','actions');
    actions.append(button('order','Embaralhar', () => submit({op:'order',shuffle: !state.seed})));
    if (ctx.isHost()) actions.append(button('new','Nova cartela', () => {
      formMode = true;
      render();
    }));
    content.replaceChildren(element('div','name',board.title),status,grid,actions);
  }
  function render() {
    if (destroyed || panel.hidden) return;
    lastHost = ctx.isHost();
    const view = !board || formMode ? (lastHost ? 'setup' : 'wait') : board.id;
    if (rendered !== view) {
      rendered = view;
      if (view === 'setup') setup();
      else if (view === 'wait') content.replaceChildren(element('p',null,'A cartela aparece aqui quando o anfitrião criar o bingo.'));
      else drawBoard();
      panel.scrollTop = 0;
    }
    if (!board || formMode) return;
    const order = permute(board.cells,state.seed);
    let count = 0;
    for (const [index,cell] of cells.entries()) {
      const on = !!(state.mask & (1 << index));
      if (on) count++;
      if (cell.textContent !== order[index]) cell.textContent = order[index];
      cell.setAttribute('aria-pressed',String(on));
      cell.title = order[index];
    }
    const reorder = panel.querySelector('#kb-order');
    reorder.hidden = state.locked;
    reorder.textContent = state.seed ? 'Ordem da sala' : 'Embaralhar';
    panel.querySelector('#kb-progress').textContent = count + ' de ' + cells.length;
    panel.querySelector('#kb-win').textContent = state.wins === 3 ? 'Cartela cheia!' : state.wins === 1 ?
      'Bingo!' : state.locked ? 'Complete uma linha' : 'Marque o que acontecer';
  }
  session.refresh();
  return {
    receive:session.receive,
    sync:session.sync,
    refresh() {
      session.refresh();
      if (!panel.hidden && lastHost !== ctx.isHost()) { rendered = ''; render(); }
      if (confetti && ctx.isEco()) endFx();
    },
    destroy() {
      destroyed = true;
      controller?.abort();
      session.clear();
      endFx();
      toggle.remove();
      panel.remove();
    },
  };
}
