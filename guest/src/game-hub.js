// Os cartuchos 0 a 15 correspondem à folha compartilhada da forja.
// Os nomes dos protocolos são independentes dos títulos exibidos no catálogo.
const filters = [
  ['all', 'Todos'], ['arcade', 'Mini-Arcade'], ['mini', 'Passar o Tempo'], ['party', 'Party & Criativos'],
  ['quiz', 'Quiz & Adivinhação'], ['coop', 'RPG & Co-op'],
];
const ARCADE_GLYPHS = Object.freeze({
  xadrez: '♟',
  damas: '⛀',
  ligue4: '🔴',
  'pong-arcade': '🏓',
  'velha-arcade': '✕',
});
const genres = [
  // engine, identificador de rede, filtro, título, explicação, nº de jogadores, cor
  ['party', 'telefone', 'party', 'Telefone Pixel', 'Passe de frase a desenho e veja a confusão.', '2–4', 'rose'],
  ['party', 'infiltrado', 'party', 'Infiltrado da Kami', 'Dê pistas sem entregar o segredo.', '3–4', 'jade'],
  ['party', 'tribunal', 'party', 'Tribunal Absurdo', 'Sobreviva com três objetos e um plano.', '2–4', 'amber'],
  ['party', 'rpg', 'coop', 'RPG Vivo', 'Escolha uma classe e mude a história.', '2–4', 'iris'],
  ['party', 'blefe', 'party', 'Sinopse Falsa', 'Invente uma história e engane a sala.', '2–4', 'rose'],
  ['party', 'guess', 'quiz', 'Pôster misterioso', 'Reconheça o cenário com cinco pistas.', '2–4', 'aqua'],
  ['party', 'sintonia', 'coop', 'Sintonia da Dupla', 'Descubram o que vocês têm em comum.', '2 ou 4', 'rose'],
  ['party', 'quiz', 'quiz', 'Quiz cultural', 'Acerte em sequência contra o relógio.', '2–4', 'amber'],
  ['party', 'gartic', 'party', 'Gartic 32×32', 'Desenhe em turnos ou tente adivinhar.', '2–4', 'iris'],
  ['mini', 'ttt', 'mini', 'Jogo da Velha', 'Alinhe três casas contra o bot ou um amigo.', '1–2', 'aqua'],
  ['mini', 'pong', 'mini', 'Pong', 'Rebata a bola e vença o duelo de raquetes.', '1–2', 'jade'],
  ['mini', 'pixel', 'mini', 'Quadro 32×32', 'Pinte em grupo e salve sua arte em PNG.', '1–4', 'amber'],
  ['classic', 'quiz', 'quiz', 'Quiz clássico', 'Responda às perguntas no seu ritmo.', '1–4', 'rose'],
  ['classic', 'guess', 'quiz', 'Adivinha pela imagem', 'Revele o título por trás dos pixels.', '1–4', 'aqua'],
  ['classic', 'gartic', 'party', 'Gartic clássico', 'Ilustre a palavra e peça a nota da Kami.', '1–4', 'jade'],
  ['classic', 'rpg', 'coop', 'Mini-RPG', 'Vote nos rumos de uma aventura de 5 min.', '1–4', 'amber'],
  ['arcade', 'xadrez', 'arcade', 'Xadrez 16-bit', 'Regras completas P2P ou contra a IA da Kami.', '1–2', 'amber'],
  ['arcade', 'damas', 'arcade', 'Damas 16-bit', 'Captura obrigatória, dama livre e IA da Kami.', '1–2', 'rose'],
  ['arcade', 'ligue4', 'arcade', 'Ligue 4', 'Alinhe 4 fichas em duelo P2P ou solo com a Kami.', '1–2', 'aqua'],
  ['arcade', 'pong-arcade', 'arcade', 'Pong 60 FPS', 'PC × Celular a 60 FPS ou duelo contra a Kami.', '1–2', 'jade'],
  ['arcade', 'velha-arcade', 'arcade', 'Velha P2P', 'Clássico 3×3 instantâneo com a sala ou a Kami.', '1–2', 'iris'],
];

export const GAME_CATALOG = Object.freeze(genres.map(([engine, mode, category, title, description, players, color], icon) =>
  Object.freeze({engine, mode, category, title, description, players, color, icon, reward:10})));

export const PARTY_GAMES = Object.freeze(Object.fromEntries(
  GAME_CATALOG.filter(g => g.engine === 'party').map(g => [g.mode, Object.freeze([g.title, g.description])])
));

export function catalogFor({desktop = true, filter = 'all'} = {}) {
  return GAME_CATALOG.filter(g => (desktop || g.engine === 'party' || g.engine === 'arcade') && (filter === 'all' || g.category === filter));
}

function add(container, tag, cls, label) {
  const element = document.createElement(tag);
  element.className = cls;
  if (label) element.textContent = label;
  container.append(element);
  return element;
}

// O convidado pode inspecionar os modos disponíveis sem enviar convites nem
// ganhar a autoridade do anfitrião. A partida continua nos controladores originais.
export function mountGameHub(parent, {desktop, host, onSelect}) {
  const catalog = catalogFor({desktop});
  const hub = add(parent, 'section', 'game-hub');
  const filtersBar = add(hub, 'div', 'gh-filters');
  filtersBar.setAttribute('role', 'group');
  filtersBar.setAttribute('aria-label', 'Filtrar jogos');
  if (desktop && host && document.getElementById('kamibox-open')) {
    const box=add(filtersBar,'button','gh-kamibox','📺 Palco KamiBox');
    box.type='button';
    box.addEventListener('click',()=>{
      if (busy) return;
      parent.closest('dialog')?.close();
      document.getElementById('kamibox-open')?.click();
    });
  }
  for (const [id, label] of [['mini-arcade-open', '🕹️ Mini-Arcade'], ['pet-race-open', '🏇 Corrida'], ['tier-list-open', '📊 Tier List']]) {
    if (document.getElementById(id)) {
      const btn = add(filtersBar, 'button', 'gh-kamibox', label);
      btn.type = 'button';
      btn.addEventListener('click', () => {
        if (busy) return;
        parent.closest('dialog')?.close();
        document.getElementById(id)?.click();
      });
    }
  }
  const grid = add(hub, 'div', 'gh-grid');
  grid.id = 'party-picker';
  const footer = add(hub, 'div', 'gh-footer');
  const count = add(footer, 'span', 'gh-count');
  const note = add(footer, 'span', 'gh-note');
  note.setAttribute('role', 'status');
  const instructions = host ? '+10 por partida jogada, +5 se vencer. Intervalo de 5 s. No Pixel, salve pelo menos 8 pixels.'
    : 'O anfitrião envia o convite. Toque em um jogo para saber mais.';
  const buttons = [], cards = [];
  let filter = 'all', busy = false;
  function choose(key) {
    filter = key;
    const selected = catalogFor({desktop, filter});
    for (const button of buttons) button.setAttribute('aria-pressed', String(button.dataset.filter === key));
    for (const [game, card] of cards) card.hidden = !selected.includes(game);
    count.textContent = selected.length + (selected.length === 1 ? ' jogo' : ' jogos');
    note.textContent = instructions;
    grid.scrollTop = 0;
  }
  for (const [key, label] of filters) {
    if (!catalog.some(game => key === 'all' || game.category === key)) continue;
    const tab = add(filtersBar, 'button', 'gh-filter', label);
    tab.type = 'button';
    tab.dataset.filter = key;
    tab.onclick = () => choose(key);
    buttons.push(tab);
  }
  for (const game of catalog) {
    const {mode, engine, title, description, icon, color, players, reward} = game;
    const card = add(grid, 'button', 'gh-card');
    card.type = 'button';
    card.dataset[engine === 'party' ? 'mode' : engine === 'mini' ? 'mini' : engine === 'arcade' ? 'arcade' : 'kamiGameMode'] = mode;
    card.dataset.color = color;
    const tile = add(card, 'span', 'gh-tile');
    tile.setAttribute('aria-hidden', 'true');
    if (engine === 'arcade') {
      const glyph = add(tile, 'span', 'gh-arcade-glyph', ARCADE_GLYPHS[mode] || '🕹');
      glyph.style.fontSize = '34px';
      glyph.style.lineHeight = '1';
      glyph.style.textShadow = '2px 2px 0 #080b14';
    } else {
      const art = add(tile, 'span', 'gh-art');
      art.style.backgroundPosition = (icon % 4) * 100 / 3 + '% ' + Math.floor(icon / 4) * 100 / 3 + '%';
    }
    const detail = add(card, 'span', 'gh-detail');
    add(detail, 'strong', 'gh-name', title);
    add(detail, 'span', 'gh-copy', description);
    const tags = add(detail, 'span', 'gh-tags');
    add(tags, 'span', 'gh-players', players + ' jog.');
    add(tags, 'span', 'gh-reward', '+' + reward + ' Kami Coins');
    const canStart = host || engine === 'mini' || engine === 'arcade';
    card.title = canStart ? description : 'O anfitrião escolhe a partida.';
    card.onclick = () => {
      if (busy) return;
      if (engine === 'arcade') {
        parent.closest('dialog')?.close();
        if (document.getElementById('mini-arcade-open')) {
          window.dispatchEvent(new CustomEvent('kami-mini-arcade-open', { detail: { game: mode } }));
        } else {
          onSelect?.(game);
        }
        return;
      }
      if (canStart) onSelect(game);
      else note.textContent = title + ' · ' + players + ' jogadores. Peça um convite ao anfitrião.';
    };
    cards.push([game, card]);
  }
  choose(filter);
  return {
    setBusy(next) {
      busy = next;
      for (const button of buttons) button.disabled = busy;
      for (const [, card] of cards) card.disabled = busy;
      note.textContent = busy ? 'A Kami está preparando a rodada…' : instructions;
    },
  };
}
