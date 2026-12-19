import { CLIMATES, climateAsset } from './climates.js?v=142';

const DAYS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
const INTENSITIES = [
  ['full', 'Completa'],
  ['subtle', 'Sutil'],
  ['clean', 'Limpa'],
];
const BY_ID = new Map(CLIMATES.map(scene => [scene.id, scene]));

function element(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text) node.textContent = text;
  return node;
}

function button(cls, label, action) {
  const node = element('button', cls, label);
  node.type = 'button';
  node.addEventListener('click', action);
  return node;
}

function group(cls, label) {
  const node = element('div', cls);
  node.setAttribute('role', 'group');
  node.setAttribute('aria-label', label);
  return node;
}

function pressed(node, active) {
  node.setAttribute('aria-pressed', String(active));
}

function preview() {
  const image = element('img', 'climate-preview');
  image.width = 320;
  image.height = 180;
  image.alt = '';
  image.draggable = false;
  return image;
}

// Um cartucho de paisagem em 18 × 14. Pintado uma vez, só quando a galeria abre.
function landscape() {
  const icon = element('canvas', 'climate-icon');
  icon.width = 18;
  icon.height = 14;
  icon.setAttribute('aria-hidden', 'true');
  const ctx = icon.getContext('2d');
  if (!ctx) return icon;
  const colors = {
    n: '#1d1e52', b: '#50458d', v: '#a763aa', c: '#eb7d8b', a: '#ffbb6a',
    s: '#fff1aa', p: '#824e84', m: '#414074', l: '#66d9de', t: '#263051',
  };
  [
    'nnnnnnnnnnnnnnnnnn',
    'nnnnnsnnnnnnnnnnnn',
    'nbbnbbbnbbbbbbbsbn',
    'nbbbbbbbssbbbbbbbn',
    'nvvsvvvssssvvvvvvn',
    'nvvvvvssssssvvvvvn',
    'nccpccssssssccppcn',
    'ncpppccssssccppppn',
    'nppmpppaasapppmmmn',
    'nmmmmpppppppmmmtmn',
    'ntmmmmmllslmmmtttn',
    'ntttmllllllslltttn',
    'ntttttlllslltttttn',
    'nnnnnnnnnnnnnnnnnn',
  ].forEach((row, y) => {
    for (const [x, color] of [...row].entries()) {
      ctx.fillStyle = colors[color];
      ctx.fillRect(x, y, 1, 1);
    }
  });
  return icon;
}

// Navegação espacial sem substituir Tab, Enter ou os atalhos do sistema.
function moveFocus(event, cards) {
  if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
  const index = cards.indexOf(event.target);
  if (index < 0 || !['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
  const columns = cards.filter(card => card.offsetTop === cards[0].offsetTop).length;
  const next = {
    ArrowRight: index + 1, ArrowLeft: index - 1, ArrowDown: index + columns,
    ArrowUp: index - columns, Home: 0, End: cards.length - 1,
  }[event.key];
  event.preventDefault();
  cards[next]?.focus();
}

/**
 * A configuração pertence ao cliente. Um toque escreve somente a diferença,
 * sem compartilhar a preferência do visitante com o anfitrião.
 */
export function createClimateGallery({ getSettings, onChange, onClassic, onCustom }) {
  let dialog;
  let day;
  let render;
  function close() {
    if (dialog?.open) dialog.close();
  }
  function sync() {
    if (dialog?.open) render(getSettings());
  }
  function commit(patch) {
    onChange(patch);
    sync();
  }
  function choose(id) {
    const settings = getSettings();
    if (settings.mode !== 'weekly') {
      commit({mode:'fixed', fixed:id});
      return;
    }
    if (day === 5 && settings.fridayHorror) return;
    const week = [...settings.week];
    week[day] = id;
    commit({week});
  }

  function build() {
    dialog = element('dialog', 'climate-gallery');
    dialog.id = 'climate-gallery';
    dialog.setAttribute('aria-labelledby', 'climate-title');

    const header = element('header', 'climate-header');
    const title = element('h2', '', 'Climas');
    title.id = 'climate-title';
    const status = element('span', 'climate-status');
    status.setAttribute('role', 'status');
    const exit = button('climate-exit', '×', close);
    exit.setAttribute('aria-label', 'Fechar climas');
    header.append(landscape(), title, status, exit);

    const body = element('div', 'climate-body');
    const bar = element('div', 'climate-toolbar');
    const modes = group('climate-options', 'Como escolher o clima');
    const fixed = button('climate-button', 'Fixar clima', () => {
      const s = getSettings();
      commit({mode:'fixed', fixed:BY_ID.has(s.active) ? s.active : s.fixed});
    });
    fixed.dataset.climateMode = 'fixed';
    const weekly = button('climate-button', 'Ciclo semanal', () => {
      day = new Date().getDay();
      commit({mode:'weekly'});
    });
    weekly.dataset.climateMode = 'weekly';
    modes.append(fixed, weekly);
    const intensity = group('climate-options climate-intensity', 'Intensidade da decoração');
    const levels = INTENSITIES.map(([id, label]) => {
      const b = button('climate-button', label, () => commit({intensity:id}));
      b.dataset.climateIntensity = id;
      return b;
    });
    intensity.append(...levels);
    const intensityRow = element('div', 'climate-intensity-row');
    intensityRow.append(element('span', '', 'Intensidade da decoração'), intensity);
    bar.append(modes, intensityRow);

    const schedule = element('section', 'climate-schedule');
    const days = group('climate-week', 'Escolha o dia que deseja configurar');
    const slots = DAYS.map((name, index) => {
      const slot = button('climate-day', '', () => {
        day = index;
        sync();
      });
      slot.dataset.weekday = String(index);
      const image = preview();
      slot.append(image, element('span', '', name.slice(0, 3)));
      days.append(slot);
      return {slot, image};
    });
    const friday = button('climate-friday', 'Sexta de Terror automática', () =>
      commit({fridayHorror:!getSettings().fridayHorror}));
    friday.id = 'climate-friday';
    friday.setAttribute('role', 'switch');
    const editDay = element('span', 'climate-edit-day');
    editDay.setAttribute('aria-live', 'polite');
    const tools = element('div', 'climate-week-tools');
    tools.append(friday, editDay);
    schedule.append(days, tools);

    const grid = group('climate-grid', 'Cenários disponíveis');
    const cards = CLIMATES.map(scene => {
      const card = button('climate-card', '', () => choose(scene.id));
      card.dataset.climateId = scene.id;
      card.style.setProperty('--climate-tone', scene.accent);
      card.style.setProperty('--climate-sky', scene.bg);
      card.title = scene.description;
      const art = preview();
      art.src = climateAsset(scene.id, 'card');
      const seal = element('span', 'climate-seal', '✓');
      seal.setAttribute('aria-hidden', 'true');
      card.append(art, element('span', 'climate-name', scene.title), seal);
      grid.append(card);
      return card;
    });
    grid.addEventListener('keydown', e => moveFocus(e, cards));
    const dayButtons = slots.map(({slot}) => slot);
    days.addEventListener('keydown', e => moveFocus(e, dayButtons));
    body.append(bar, schedule, grid);

    const footer = element('footer', 'climate-footer');
    if (onClassic) footer.append(button('climate-button climate-classic', 'Clássicos', () => {
      close();
      onClassic();
    }));
    if (onCustom) footer.append(button('climate-button climate-custom', 'Meu Clima', () => {
      close();
      onCustom();
    }));
    const note = element('span', 'climate-note');
    const ok = button('climate-button climate-confirm', 'Pronto', close);
    footer.append(note, ok);
    dialog.append(header, body, footer);
    // Fechar somente com um gesto iniciado e terminado na área externa.
    let outside = false;
    const backdrop = event => {
      if (event.target !== dialog) return false;
      const {left, right, top, bottom} = dialog.getBoundingClientRect();
      return event.clientX < left || event.clientX >= right || event.clientY < top || event.clientY >= bottom;
    };
    dialog.addEventListener('pointerdown', e => { outside = backdrop(e); });
    dialog.addEventListener('click', e => { if (outside && backdrop(e)) close(); });
    dialog.addEventListener('keydown', e => { if (e.key === 'Escape') e.stopPropagation(); });
    document.body.append(dialog);

    render = s => {
      const cycle = s.mode === 'weekly';
      const locked = cycle && day === 5 && s.fridayHorror;
      const assigned = index => index === 5 && s.fridayHorror ? 'terror' : s.week[index];
      const selected = cycle ? assigned(day) : s.active;
      const active = BY_ID.get(s.active)?.title || (s.mode === 'custom' ? 'Meu Clima' : 'Clima clássico');
      status.textContent = (cycle ? 'Hoje · ' : s.mode === 'fixed' ? 'Fixo · ' : '') + active;
      note.textContent = BY_ID.get(selected)?.description || '';
      pressed(fixed, s.mode === 'fixed');
      pressed(weekly, cycle);
      for (const b of levels) pressed(b, b.dataset.climateIntensity === s.intensity);
      schedule.hidden = !cycle;
      if (cycle) {
        slots.forEach(({slot, image}, index) => {
          const scene = BY_ID.get(assigned(index));
          if (!scene) return;
          if (slot.dataset.scene !== scene.id) {
            slot.dataset.scene = scene.id;
            image.src = climateAsset(scene.id, 'card');
            const label = DAYS[index] + ' · ' + scene.title;
            slot.title = label;
            slot.setAttribute('aria-label', label);
          }
          pressed(slot, index === day);
        });
        friday.setAttribute('aria-checked', String(s.fridayHorror));
        editDay.textContent = locked ? 'Desative a opção para editar a sexta.' :
          'Escolha o clima de ' + DAYS[day].toLocaleLowerCase('pt-BR') + '.';
      }
      for (const card of cards) {
        pressed(card, card.dataset.climateId === selected);
        card.disabled = locked;
      }
    };
    return body;
  }

  let scroll;
  function open() {
    if (!dialog) scroll = build();
    if (dialog.open) return;
    day = new Date().getDay();
    render(getSettings());
    dialog.showModal();
    scroll.scrollTop = 0;
  }
  return {open, close, sync};
}
