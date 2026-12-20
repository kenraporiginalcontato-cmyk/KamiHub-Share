import { createKamiBoxClient } from './kamibox-client-state.js?v=150';
import { MAX_PLAYERS, REACTION_MS, validKamiBoxAvatar, validKamiBoxName, validKamiBoxText } from './kamibox-protocol.js?v=150';
import { paintProp } from './kamibox-art.js?v=150';
import { AVATAR_CATALOG as avatars, createAvatarElement, DEFAULT_AVATAR_ID } from './profile-avatar.js?v=150';
import { createKamiPortrait } from './kami-portrait.js?v=150';
import { fillPixels, strokePixels } from './party-board.js?v=150';

const phases = { lobby:'Camarim', prompt:'Sua vez', vote:'Votação', scoreboard:'Placar' };
const reactions = [
  ['applause','aplausos','Aplausos'], ['laugh','risadas','Risos'],
  ['boo','vaias','Vaias'], ['tomato','tomate','Tomate'],
  ['drama','martelo','Drama'], ['question','cartao','Pergunta'],
];
// kamibox-v1. A cor zero é o papel. O desenho só sai do aparelho ao ser enviado.
const colors = [
  ['#fff8e8','Borracha'], ['#191326','Preto'], ['#7d3441','Vinho'], ['#ea4258','Vermelho'],
  ['#ff863c','Laranja'], ['#ffda54','Amarelo'], ['#81d44c','Limão'], ['#198a63','Verde'],
  ['#42d4de','Ciano'], ['#4c7de8','Azul'], ['#493a99','Anil'], ['#a05bd5','Roxo'],
  ['#f589b7','Rosa'], ['#ffc28e','Pêssego'], ['#a75d38','Marrom'], ['#81748c','Cinza'],
];
const blank = '0'.repeat(1024);
function add(parent, tag, cls, text, id) {
  const el = document.createElement(tag);
  if (cls) el.className = 'kbc-' + cls;
  if (id) el.id = 'kamibox-' + id;
  if (text) el.textContent = text;
  parent.append(el);
  return el;
}
function button(parent, id, text, click, cls) {
  const el = add(parent, 'button', cls, text, id);
  el.type = 'button';
  el.onclick = click;
  return el;
}
function prop(parent, id) {
  const canvas = add(parent, 'canvas', 'icon');
  canvas.setAttribute('aria-hidden', 'true');
  paintProp(canvas, id);
  return canvas;
}
function say(el, text) {
  if (el.textContent !== text) el.textContent = text;
}
function press(el, on) {
  if (el.getAttribute('aria-pressed') !== String(on)) el.setAttribute('aria-pressed', String(on));
}
function input(parent, tag, id, label, limit, value, update) {
  const el = add(parent, tag, 'input', '', id);
  el.autocomplete = 'off';
  el.spellcheck = false;
  el.setAttribute('autocorrect','off');
  el.setAttribute('aria-label',label);
  el.maxLength = limit * 2;
  el.value = value;
  el.oninput = event => {
    if (event.isComposing) return;
    const chars = Array.from(el.value);
    if (chars.length > limit) el.value = chars.slice(0,limit).join('');
    update(el.value);
  };
  return el;
}

function drawingTools(parent, draft, pixels, paint, record, busy) {
  const palette = add(parent, 'div', 'palette');
  const choices = colors.map(([color,name], i) => {
    const code = i.toString(16);
    const b = button(palette, '', '', () => {
      draft.ink = code;
      for (const choice of choices) press(choice, choice === b);
    }, 'ink');
    b.title = name;
    b.setAttribute('aria-label',name);
    b.dataset.ink = code;
    b.style.backgroundColor = color;
    press(b, draft.ink === code);
    return b;
  });
  const tools = add(parent, 'div', 'row');
  const width = button(tools, 'brush', draft.width+' px', () => {
    draft.width = draft.width === 1 ? 2 : 1;
    say(width,draft.width+' px');
  });
  width.title = 'Alternar pincel de um ou dois pixels';
  const fill = button(tools, 'fill', 'Balde', () => {
    draft.fill = !draft.fill;
    press(fill, draft.fill);
  });
  press(fill, draft.fill);
  const undo = button(tools, 'undo', 'Desfazer', () => {
    if (busy() || !draft.history.length) return;
    pixels.splice(0,1024,...draft.history.pop());
    paint();
  });
  const clear = button(tools, 'clear', 'Limpar', () => {
    if (busy()) return;
    const previous = draft.grid;
    pixels.fill('0');
    paint();
    record(previous);
  });
  return {clear,undo};
}

function paintPixels(pen, pixels, painted = '') {
  for (let i = 0; i < pixels.length; i++) {
    if (painted[i] === pixels[i]) continue;
    pen.fillStyle = colors[parseInt(pixels[i],16)][0];
    pen.fillRect(i % 32,i >> 5,1,1);
  }
}

function drawing(parent, draft, send, card) {
  const single = card.kind === 'stroke';
  const paper = add(parent, 'div', 'paper');
  const canvas = add(paper, 'canvas', '', '', 'canvas');
  canvas.width = canvas.height = 32;
  canvas.tabIndex = 0;
  canvas.setAttribute('aria-label',single ? 'Segure espaço e mova com as setas. Solte para encerrar seu traço.' :
    'Desenho em 32 por 32. Use o dedo ou as setas e a barra de espaço.');
  const pen = canvas.getContext('2d');
  const cursor = add(paper, 'span', 'cursor');
  cursor.hidden = true;
  const pixels = Array.from(draft.grid);
  let pointer = null, before, last, painted = '', x = 15, y = 15;
  const busy = () => pointer !== null;
  const locked = () => single && draft.grid !== card.grid;
  const tools = single ? null : drawingTools(parent,draft,pixels,paint,record,busy);
  const hint = single ? add(parent,'div','stroke') : null;
  if (single) hint.style.setProperty('--ink',colors[parseInt(card.color,16)][0]);
  const submit = button(parent, 'submit', single ? 'Enviar traço' : 'Enviar desenho', () => {
    if (!busy()) send(draft.grid);
  }, 'primary');
  function paint() {
    draft.grid = pixels.join('');
    paintPixels(pen,pixels,painted);
    painted = draft.grid;
    const empty = painted === (card.grid ?? blank);
    if (submit.disabled !== empty) submit.disabled = empty;
    if (single) {
      say(hint,empty ? 'Faça um traço sem levantar o dedo.' : busy() ? 'Solte para concluir.' : 'Traço pronto!');
      return;
    }
    const {clear,undo} = tools;
    if (clear.disabled !== empty) clear.disabled = empty;
    if (undo.disabled !== !draft.history.length) undo.disabled = !draft.history.length;
  }
  function record(previous) {
    if (single) {
      if (locked()) say(hint,'Traço pronto!');
      return;
    }
    if (previous === draft.grid) return;
    if (draft.history.length === 32) draft.history.shift();
    draft.history.push(previous);
    if (tools.undo.disabled) tools.undo.disabled = false;
  }
  function point(e) {
    const r = canvas.getBoundingClientRect();
    const cell = t => Math.min(31,Math.max(0,Math.floor(t * 32)));
    return [cell((e.clientX - r.left) / r.width), cell((e.clientY - r.top) / r.height)];
  }
  function mark(next) {
    if (draft.fill) fillPixels(pixels,...next,draft.ink);
    else strokePixels(pixels,...last,...next,draft.ink,draft.width);
    last = next;
    paint();
  }
  canvas.onpointerdown = e => {
    if (e.button !== 0 || busy() || locked()) return;
    e.preventDefault();
    cursor.hidden = true;
    pointer = e.pointerId;
    canvas.setPointerCapture(pointer);
    before = draft.grid;
    last = point(e);
    mark(last);
  };
  canvas.onpointermove = e => {
    if (pointer !== e.pointerId || draft.fill) return;
    const next = point(e);
    if (next[0] !== last[0] || next[1] !== last[1]) mark(next);
  };
  canvas.onpointerup = canvas.onpointercancel = canvas.onlostpointercapture = e => {
    if (pointer !== e.pointerId) return;
    pointer = null;
    record(before);
  };
  const stopKeyboard = () => {
    if (pointer !== -1) return;
    pointer = null;
    record(before);
  };
  canvas.onblur = () => { cursor.hidden = true; stopKeyboard(); };
  canvas.onkeyup = e => { if (e.key === ' ' || e.key === 'Enter') stopKeyboard(); };
  canvas.onkeydown = e => {
    if (pointer !== -1 && (busy() || locked())) return;
    switch (e.key) {
      case 'ArrowUp': y = Math.max(0,y-1); break;
      case 'ArrowDown': y = Math.min(31,y+1); break;
      case 'ArrowLeft': x = Math.max(0,x-1); break;
      case 'ArrowRight': x = Math.min(31,x+1); break;
      case 'Enter': case ' ':
        if (pointer === -1) { e.preventDefault(); return; }
        before = draft.grid;
        last = [x,y];
        if (single) pointer = -1;
        else { mark(last); record(before); }
        break;
      default: return;
    }
    e.preventDefault();
    if (pointer === -1) mark([x,y]);
    cursor.hidden = false;
    cursor.style.left = x * 100 / 32 + '%';
    cursor.style.top = y * 100 / 32 + '%';
  };
  paint();
}

function assembly(parent, draft, card, send) {
  const builder = add(parent,'div','builder');
  const preview = add(builder,'figure','assembly');
  const frame = add(preview,'canvas','','','preview');
  const caption = add(preview,'figcaption');
  const pixels = document.createElement('canvas');
  pixels.width = pixels.height = 32;
  const ink = pixels.getContext('2d');
  const stage = frame.getContext('2d');
  const choices = [];
  function choose(key, labels) {
    const row = key === 'slogan' ? add(parent,'div','slogans') : add(builder,'div','row');
    const group = labels.map((label,i) => {
      const b = button(row,'',label,() => {
        if (draft[key] === i) return;
        draft[key] = i;
        render();
      });
      b.dataset[key] = i;
      return b;
    });
    choices.push([key,group]);
  }
  function render() {
    for (const [key,group] of choices) group.forEach((b,i) => press(b,draft[key] === i));
    const vhs = draft.style === 1;
    paintProp(frame,vhs ? 'vhs' : 'camiseta');
    paintPixels(ink,card.drawings[draft.drawing]);
    stage.imageSmoothingEnabled = false;
    // Recortes da forja de molduras em 96 × 96.
    if (vhs) stage.drawImage(pixels,23,22,48,48);
    else stage.drawImage(pixels,28,27,40,40);
    frame.setAttribute('aria-label',(vhs ? 'Capa VHS' : 'Camiseta')+' com o desenho '+(draft.drawing+1));
    say(caption,card.slogans[draft.slogan]);
  }
  choose('drawing',['Arte 1','Arte 2']);
  choose('style',['Camiseta','Capa VHS']);
  choose('slogan',card.slogans);
  button(parent,'submit','Enviar montagem',() => send(draft.drawing*6 + draft.slogan*2 + draft.style),'primary');
  render();
}

function multi(parent, draft, items, send) {
  add(parent,'div','hint','Marque uma ou mais opções.');
  const list = add(parent,'div','multi');
  const submit = button(parent,'submit','Confirmar seleção',() => send(draft.mask),'primary');
  submit.disabled = !draft.mask;
  items.forEach((label,i) => {
    const bit = 1 << i;
    const b = button(list,'',label,() => {
      draft.mask ^= bit;
      press(b,!!(draft.mask & bit));
      if (submit.disabled !== !draft.mask) submit.disabled = !draft.mask;
    });
    b.dataset.multi = i;
    press(b,!!(draft.mask & bit));
  });
}

const symbols = [['estrela','Estrela'],['tomate','Tomate'],['coroa','Coroa'],['lanterna','Lanterna']];
function memory(parent, draft, card, until, send) {
  const title = add(parent,'div','hint','Memorize a ordem!');
  const strip = add(parent,'div','pattern','','pattern');
  function display(value) {
    strip.replaceChildren();
    for (let i = 0; i < card.pattern.length; i++) {
      const cell = add(strip,'span');
      if (i < value.length) prop(cell,symbols[value[i]][0]);
      else cell.textContent = '·';
    }
    strip.setAttribute('aria-label',Array.from(value,k=>symbols[k][1]).join(', '));
  }
  function play() {
    if (!parent.isConnected || strip.parentNode !== parent) return;
    say(title,'Repita a sequência.');
    const row = add(parent,'div','keys');
    const undo = button(parent,'undo','Desfazer',() => { draft.text = draft.text.slice(0,-1); update(); });
    const submit = button(parent,'submit','Confirmar sequência',() => send(draft.text),'primary');
    const keys = symbols.map(([icon,label],i) => {
      const b = button(row,'','',() => { draft.text += i; update(); });
      b.dataset.symbol = i;
      prop(b,icon);
      add(b,'span','',label);
      return b;
    });
    function update() {
      display(draft.text);
      const full = draft.text.length === card.pattern.length;
      submit.disabled = !full;
      undo.disabled = !draft.text.length;
      keys.forEach(b=>{ b.disabled = full; });
    }
    update();
  }
  const remaining = Math.min(3000,until-Date.now());
  if (remaining <= 0) return play();
  display(card.pattern);
  return setTimeout(play,remaining);
}

function registration(parent, profile, audience, join) {
  const marquee = add(parent, 'div', 'marquee');
  prop(marquee, 'estrela');
  marquee.append(createKamiPortrait(64,'feliz'));
  prop(marquee, 'estrela');
  add(parent, 'h2', 'title', audience ? 'Plateia VIP' : 'Quem vai jogar?');
  const form = add(parent, 'form', 'form');
  const label = add(form, 'label', 'label', 'Seu apelido');
  label.htmlFor = 'kamibox-name';
  const name = input(form, 'input', 'name', 'Seu apelido', 24, profile.name, value => { profile.name = value; });
  name.enterKeyHint = 'done';
  name.placeholder = 'Até 24 caracteres';
  const row = add(form, 'div', 'carousel');
  let index = Math.max(0,avatars.findIndex(a => a.id === profile.avatarId));
  button(row, 'prev', '◀', () => choose(-1)).setAttribute('aria-label','Avatar anterior');
  const face = add(row, 'div', 'avatar');
  face.setAttribute('aria-live','polite');
  button(row, 'next', '▶', () => choose(1)).setAttribute('aria-label','Próximo avatar');
  function choose(delta) {
    index = (index + delta + avatars.length) % avatars.length;
    const avatar = avatars[index];
    profile.avatarId = avatar.id;
    face.replaceChildren(createAvatarElement(avatar.id,52),avatar.label);
  }
  choose(0);
  add(form, 'button', 'primary', audience ? 'Entrar na plateia' : 'Entrar no show', 'join').type = 'submit';
  form.onsubmit = e => {
    e.preventDefault();
    join(name.value.trim(),profile.avatarId);
  };
}

function scores(parent, state, save) {
  const {finish} = state;
  const title = add(parent,'h2','title',finish ? finish.title : 'Placar',finish ? 'finish' : '');
  title.prepend(prop(title,'trofeu'));
  const list = add(parent,'ol','scores','','scores');
  let rank = 0, previous;
  [...state.players].sort((a,b) => b.score-a.score).forEach((player,i) => {
    if (previous !== player.score) rank = i+1;
    previous = player.score;
    const li = add(list,'li');
    if (player.id === state.id) li.dataset.self = 'true';
    if (finish?.champions.includes(player.id)) {
      prop(li,'coroa');
      li.setAttribute('aria-label','Campeão · '+player.name+' · '+player.score+' pontos');
    } else add(li,'span','',rank+'º');
    li.append(createAvatarElement(player.avatarId,28));
    add(li,'span','',player.name);
    add(li,'strong','',player.score+' pts');
  });
  if (finish && save) {
    const trophy = button(parent,'trophy','Guardar troféu',() => {
      if (save(finish)) {
        say(trophy,'Troféu guardado!');
        trophy.disabled = true;
      } else say(trophy,'Tentar guardar de novo');
    },'primary');
  }
}

// Uma instância por sala do Link Web. A máquina de estados valida o contrato
// e guarda a credencial e o recibo local. Rascunhos nunca vão ao storage.
export function mountKamiBoxController(ctx) {
  const client = ctx.getClient();
  const abort = new AbortController();
  const roomCode = client.roomCode;
  const hostId = () => client.roomOwnerPeerId;
  let storage;
  try { storage = window.sessionStorage; } catch { /* Navegação privada. */ }
  const dialog = add(document.body,'dialog','','','controller');
  dialog.setAttribute('aria-label','KamiBox · Controle secreto');
  const shell = add(dialog,'div','shell');
  const header = add(shell,'header','head');
  prop(header,'modo');
  const brand = add(header,'div','brand');
  const heading = add(brand,'h1','','KamiBox');
  heading.tabIndex = -1;
  heading.autofocus = true;
  add(brand,'span','','Controle secreto');
  const video = button(header,'video','Ver vídeo',() => showVideo());
  video.title = 'Ver o vídeo do palco';
  const ticket = add(shell,'section','ticket');
  const meta = add(ticket,'div','meta');
  meta.setAttribute('aria-live','polite');
  const role = add(meta,'strong','','','role');
  const phase = add(meta,'span','','','phase');
  const panel = add(ticket,'div','body');
  const notice = add(ticket,'div','notice','','notice');
  notice.setAttribute('role','status');
  const crowd = add(ticket,'div','crowd');
  crowd.hidden = true;
  const caption = add(shell,'div','caption','','caption');
  const audio = add(shell,'footer','row');
  const voice = button(audio,'voice','',() => { ctx.voice.toggleVoice(); updateAudio(); });
  const effects = button(audio,'sfx','',() => { ctx.voice.toggleSfx(); updateAudio(); });
  const back = button(ctx.stage,'return','Controle secreto',() => {
    refresh();
    inVideo = false;
    ctx.onAndroidVideo?.(false);
    render();
  });
  back.hidden = true;
  const profile = {
    name:validKamiBoxName(client.displayName) ? client.displayName : '',
    avatarId:validKamiBoxAvatar(client.avatarId) ? client.avatarId : DEFAULT_AVATAR_ID,
  };
  const hud = ctx.stage.querySelector('.kv-speech');
  const line = hud?.querySelector('.kv-caption');
  const subtitles = new MutationObserver(updateCaption);
  let state, active = false, inVideo = false, owner, destroyed = false;
  let view = '', draft, draftKey = '', pending, cooling, cue = '', cueTimer, memoryTimer;
  const current = () => !destroyed && !ctx.signal.aborted && ctx.getClient() === client && client.roomCode === roomCode;
  const machine = createKamiBoxClient({
    roomCode, storage, hostId,
    send:(payload,id) => !!id && current() && id === hostId() && ctx.send(payload,id),
    onFinish:(finish,id) => { if (current()) ctx.finishBox?.(finish,id); },
    onChange:next => {
      if (!current()) return;
      if (next.phase === 'closed') { end(); return; }
      if (state && state.session !== next.session) end();
      if (!active) {
        active = true;
        owner = hostId();
        ctx.setBoxActive(true);
      }
      state = next;
      ctx.onAndroidTurn?.(next);
      render();
    },
    onSpeech:({text}) => {
      if (!current() || !active) return;
      cue = text;
      clearTimeout(cueTimer);
      cueTimer = setTimeout(() => { cue = ''; updateCaption(); },7000);
      updateCaption();
    },
  });
  const buttons = reactions.map(([id,art,label]) => {
    const b = button(crowd,'','',() => {
      if (cooling || !machine.react(id)) return;
      for (const item of buttons) item.disabled = true;
      cooling = setTimeout(ready,REACTION_MS);
    });
    b.dataset.react = id;
    prop(b,art);
    add(b,'span','',label);
    return b;
  });
  const question = buttons.find(b=>b.dataset.react === 'question');
  function ready() {
    clearTimeout(cooling);
    cooling = null;
    for (const item of buttons) if (item.disabled) item.disabled = false;
  }
  function updateCaption() {
    if (dialog.open) say(caption, line && !hud.hidden ? line.textContent : cue);
  }
  function updateAudio() {
    const { muted,sfx } = ctx.voice.getAudio();
    press(voice,!muted);
    say(voice,muted ? 'Sem voz' : 'Voz ligada');
    press(effects,sfx);
    say(effects,sfx ? 'Efeitos ligados' : 'Sem efeitos');
  }
  function viewport() {
    if (!dialog.open || !window.visualViewport) return;
    const { height,offsetTop,scale } = window.visualViewport;
    if (scale !== 1) return;
    const h = Math.round(height)+'px', top = Math.round(offsetTop)+'px';
    if (dialog.style.height !== h) dialog.style.height = h;
    if (dialog.style.top !== top) dialog.style.top = top;
  }
  function erase() {
    clearTimeout(memoryTimer);
    clearTimeout(pending);
    pending = null;
    view = '';
    if (panel.childElementCount) panel.replaceChildren();
    if (panel.dataset.drawing) delete panel.dataset.drawing;
    say(notice,'');
  }
  function hide() {
    subtitles.disconnect();
    erase();
    if (dialog.open) dialog.close();
    say(caption,'');
    say(phase,'');
    say(role,'');
    if (!crowd.hidden) crowd.hidden = true;
  }
  function showVideo() {
    if (!active) return;
    inVideo = true;
    ctx.onAndroidVideo?.(true);
    back.hidden = false;
    hide();
    back.focus({preventScroll:true});
  }
  function end() {
    hide();
    ready();
    clearTimeout(cueTimer);
    cue = draftKey = '';
    state = owner = draft = null;
    inVideo = false;
    if (!back.hidden) back.hidden = true;
    if (active) ctx.setBoxActive(false);
    active = false;
  }
  // A confirmação é a próxima projeção do anfitrião. Nunca anunciar um voto
  // ou uma resposta como aceitos apenas por terem entrado no DataChannel.
  function submit(action) {
    if (pending || !dialog.open) return;
    const sentFrom = view;
    ctx.voice.unlock();
    if (!action()) {
      say(notice,'Não deu para enviar. Tente de novo.');
      return;
    }
    if (sentFrom !== view) return;
    say(notice,'Aguardando confirmação do palco…');
    pending = setTimeout(() => {
      pending = null;
      say(notice,'Ainda sem confirmação. Tente de novo.');
      machine.resume();
    },4000);
  }
  function join(name, avatarId) {
    if (!validKamiBoxName(name)) {
      say(notice,'Inclua uma letra ou um número no apelido. Evite sinais especiais.');
      return;
    }
    submit(() => machine.join(name,avatarId));
  }
  function options(items, voting) {
    items.forEach((label,i) => {
      const b = button(panel,'','',() => submit(() => voting ? machine.vote(i) : machine.submit(i)),'choice');
      b.dataset[voting ? 'vote' : 'choice'] = i;
      add(b,'strong','',String.fromCharCode(65+i));
      add(b,'span','',label);
    });
  }
  function prompt() {
    const { text,kind,options:items,maxLength = 180 } = state.prompt;
    if (kind === 'drawing' || kind === 'stroke') panel.dataset.drawing = 'true';
    else if (kind !== 'assembly') add(panel,'h2','label',kind === 'wait' ? 'Na torcida' : 'Só você vê');
    add(panel,'div','prompt',text,'prompt');
    const send = value => submit(() => machine.submit(value));
    if (kind === 'wait') return add(panel,'div','watch','Olhe para a tela do PC!');
    if (kind === 'choice') return options(items,false);
    if (kind === 'drawing' || kind === 'stroke') return drawing(panel,draft,send,state.prompt);
    if (kind === 'multi') return multi(panel,draft,items,send);
    if (kind === 'assembly') return assembly(panel,draft,state.prompt,send);
    if (kind === 'sequence') {
      memoryTimer = memory(panel,draft,state.prompt,state.memoryUntil,send);
      return;
    }
    const count = add(panel,'span','count');
    const field = input(panel,'textarea','text','Sua resposta secreta',maxLength,draft.text,value => {
      draft.text = value;
      say(count,Array.from(value).length+' / '+maxLength);
    });
    field.rows = 3;
    field.placeholder = 'Escreva sua resposta…';
    say(count,Array.from(draft.text).length+' / '+maxLength);
    button(panel,'submit','Enviar resposta',() => {
      const value = field.value.trim().replace(/[\n\r]+/g,' ');
      if (!validKamiBoxText(value,maxLength)) {
        say(notice,'Escreva uma resposta válida com até '+maxLength+' caracteres.');
        return;
      }
      submit(() => machine.submit(value));
    },'primary');
  }
  function wait(me) {
    const stage = add(panel,'div','marquee');
    prop(stage,'estrela');
    if (me) stage.append(createAvatarElement(me.avatarId,64));
    else prop(stage,'aplausos');
    prop(stage,'estrela');
    const presenting = state.phase === 'vote' && state.id === state.speaker;
    const voted = state.phase === 'vote' && state.vote != null;
    const sent = state.phase === 'prompt' && state.answer != null;
    add(panel,'h2','title',presenting ? 'A banca está votando!' : voted ? 'Voto confirmado!' : sent ? 'Resposta enviada!' :
      me ? me.name : 'Solte a torcida!');
    add(panel,'div','watch','Olhe para a tela do PC!');
    if (state.phase === 'lobby') add(panel,'div','hint',state.players.length+' / '+MAX_PLAYERS+' nas bancadas');
  }
  function render() {
    if (!state || !current() || owner !== hostId()) return;
    const { session,phase:step,round,players,role:kind,id,answer,vote } = state;
    const audience = kind === 'audience';
    const late = step !== 'lobby' || players.length >= MAX_PLAYERS;
    const me = players.find(p => p.id === id);
    const privateTurn = kind === 'player' && step === 'prompt' && state.prompt && answer == null;
    const key = privateTurn ? JSON.stringify([session,id,round,state.prompt]) : '';
    if (draftKey !== key) {
      draftKey = key;
      draft = key ? {text:'',grid:state.prompt.grid ?? blank,ink:state.prompt.color ?? '1',width:1,
        fill:false,history:[],drawing:0,style:0,slogan:0,mask:0} : null;
    }
    if (document.hidden || inVideo) return;
    if (!dialog.open) {
      ctx.closeToolbar();
      ctx.closeDrawer?.();
      if (!back.hidden) back.hidden = true;
      dialog.showModal();
      viewport();
      if (line) {
        subtitles.observe(hud,{attributes:true,attributeFilter:['hidden']});
        subtitles.observe(line,{childList:true});
      }
      updateCaption();
      updateAudio();
    }
    say(role,!kind ? 'Ao vivo' : audience ? 'Plateia VIP' : 'Jogador · '+(me?.score ?? 0)+' pts');
    const watching = privateTurn && state.prompt.kind === 'wait';
    const title = watching ? 'Aguarde' : step === 'prompt' && !privateTurn ? 'Respostas' : phases[step];
    say(phase,(round ? 'R'+round+' · ' : '')+title);
    const showReactions = audience || !!watching;
    if (crowd.hidden === showReactions) crowd.hidden = !showReactions;
    const ask = showReactions && step === 'prompt' && !!state.speaker && state.speaker !== id;
    if (question.hidden === ask) question.hidden = !ask;
    const voting = step === 'vote' && id !== state.speaker && vote == null && state.options.length;
    // Atualizações dos outros jogadores não devem reiniciar o teclado ou o traço.
    const next = JSON.stringify(!kind ? ['join',late] :
      [kind,step,round,key,answer != null,vote != null,state.speaker,voting && state.options,
        step === 'scoreboard' && players, state.finish, step === 'lobby' && players.length, me?.name,me?.avatarId]);
    if (next === view) return;
    erase();
    view = next;
    if (!kind) registration(panel,profile,late,join);
    else if (step === 'scoreboard') scores(panel,state,ctx.saveBoxTrophy);
    else if (voting) {
      add(panel,'h2','title','Toque para votar');
      options(state.options,true);
    } else if (privateTurn) prompt();
    else wait(me);
    dialog.scrollTop = 0;
  }
  function refresh() {
    if (!active || destroyed) return;
    const peer = client.peers.get(owner);
    if (!current() || hostId() !== owner || !peer || peer.closed || peer.interrupted || peer.controlDc?.readyState !== 'open') {
      machine.disconnect();
      if (active) end();
      return;
    }
  }
  function sync(id) {
    if (!current() || !id || id !== hostId()) return;
    refresh();
    machine.resume();
  }
  function receive(peer, payload) {
    if (!current() || !peer || client.peers.get(peer.id) !== peer || peer.closed ||
        peer.interrupted || peer.controlDc?.readyState !== 'open' || peer.id !== hostId()) return false;
    if (active && owner !== peer.id) machine.disconnect();
    return machine.receive(peer.id,payload);
  }
  function destroy() {
    if (destroyed) return;
    destroyed = true;
    abort.abort();
    machine.disconnect();
    end();
    dialog.remove();
    back.remove();
  }
  const { signal } = abort;
  ctx.signal.addEventListener('abort',destroy,{signal,once:true});
  dialog.addEventListener('keydown', e => e.stopPropagation(), {signal});
  dialog.addEventListener('cancel', e => { e.preventDefault(); showVideo(); }, {signal});
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) hide();
    else { refresh(); sync(hostId()); render(); }
  },{signal});
  window.visualViewport?.addEventListener('resize',viewport,{signal});
  window.visualViewport?.addEventListener('scroll',viewport,{signal});
  return {refresh,sync,receive,destroy};
}
