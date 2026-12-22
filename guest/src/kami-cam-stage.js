// Estado de apresentação local. Selecionar ou ocultar uma câmera nunca altera o envio.
export function mountCamStage(ctx, { stop, hideSelf, openSettings }) {
  const { signal } = ctx;
  const stage = ctx.stage || document.body;
  const dock = document.createElement('section');
  dock.className = 'kc-pip-dock';
  dock.id = 'kami-cam-dock';
  dock.hidden = true;
  dock.setAttribute('aria-label', 'Câmeras da sala');
  stage.append(dock);

  function node(parent, tag, name) {
    const child = document.createElement(tag);
    child.className = name;
    parent.append(child);
    return child;
  }
  function describe(el, label) {
    if (el.title === label) return;
    el.title = label;
    el.setAttribute('aria-label', label);
  }
  function button(parent, id, text, title, fn) {
    const b = node(parent, 'button', id);
    b.type = 'button';
    b.textContent = text;
    if (parent === tools) b.id = id;
    describe(b, title);
    b.onclick = fn;
    return b;
  }

  // O diálogo cobre a área do aplicativo mesmo quando o WebView não tem Fullscreen API.
  const fullscreen = node(document.body, 'dialog', 'kc-full-dialog');
  fullscreen.setAttribute('aria-label', 'Câmeras em tela cheia');
  const tools = node(dock, 'div', 'kc-stage-tools');
  const grip = node(tools, 'span', 'kc-grip');
  grip.textContent = '⠿';
  grip.title = 'Arrastar câmeras';
  const count = node(tools, 'span', 'kc-count');
  const settings = button(tools, 'kc-settings', 'Ajustar', 'Abrir câmera e microfone', () => {
    exitFullscreen();
    arrange();
    openSettings();
  });
  const stopButton = button(tools, 'kc-stop', 'Desligar', 'Desligar minha câmera', stop);
  const grid = button(tools, 'kc-grid', 'Grade', 'Mostrar todas as câmeras', () => {
    gridMode = !gridMode;
    arrange();
  });
  const expand = button(tools, 'kc-fullscreen', '⛶', 'Tela cheia', () => {
    if (fullscreen.open) exitFullscreen();
    else {
      dock.classList.add('is-fullscreen');
      fullscreen.append(dock);
      fullscreen.showModal();
      expand.focus({ preventScroll: true });
      if (!document.fullscreenElement && dock.requestFullscreen) {
        dock.requestFullscreen().then(() => {
          if (!fullscreen.open && document.fullscreenElement === dock) document.exitFullscreen().catch(() => {});
        }).catch(() => {}); // O diálogo continua disponível.
      }
    }
    arrange();
  });
  const minimize = button(tools, 'kc-minimize', '−', 'Minimizar câmeras', () => {
    minimized = !minimized;
    arrange();
  });
  const main = node(dock, 'div', 'kc-main');
  const strip = node(dock, 'div', 'kc-strip');
  const local = Symbol('local');
  const cards = new Map();
  const hidden = new Set();
  let primary, pinned = false, minimized = false, gridMode = false, broadcasting = false;
  let previous = null;
  let drag = null, position = null, nativeFull = false, destroyed = false;

  function exitFullscreen() {
    if (document.fullscreenElement === dock) document.exitFullscreen().catch(() => {});
    if (fullscreen.open) fullscreen.close();
    if (dock.parentNode === fullscreen) stage.append(dock);
    dock.classList.remove('is-fullscreen');
    nativeFull = false;
  }
  fullscreen.addEventListener('cancel', e => {
    e.preventDefault();
    exitFullscreen();
    arrange();
  });
  fullscreen.addEventListener('close', () => {
    if (!destroyed && !fullscreen.open && dock.parentNode === fullscreen) {
      exitFullscreen();
      arrange();
    }
  });
  document.addEventListener('fullscreenchange', () => {
    if (document.fullscreenElement === dock) nativeFull = true;
    else if (nativeFull) {
      exitFullscreen();
      arrange();
    }
  }, { signal });

  function move() {
    if (!position || dock.dataset.layout !== 'pip' || dock.hidden) return;
    const left = Math.min(stage.clientWidth - dock.offsetWidth - 6, position.x);
    const top = Math.min(stage.clientHeight - dock.offsetHeight - 6, position.y);
    dock.style.right = 'auto';
    dock.style.bottom = 'auto';
    dock.style.left = Math.max(0, Math.round(left)) + 'px';
    dock.style.top = Math.max(0, Math.round(top)) + 'px';
  }
  grip.onpointerdown = e => {
    const bounds = dock.getBoundingClientRect();
    drag = { id: e.pointerId, x: e.clientX - bounds.left, y: e.clientY - bounds.top };
    grip.setPointerCapture(e.pointerId);
  };
  grip.onpointermove = e => {
    if (drag?.id !== e.pointerId) return;
    const bounds = stage.getBoundingClientRect();
    position = { x: e.clientX - bounds.left - drag.x, y: e.clientY - bounds.top - drag.y };
    move();
  };
  grip.onlostpointercapture = () => { drag = null; };
  const observer = new ResizeObserver(move);
  observer.observe(stage);
  observer.observe(dock);

  function select(id) {
    primary = id;
    pinned = true;
    gridMode = false;
    arrange();
  }
  function create(id, rawName) {
    const self = id === local;
    const card = document.createElement('div');
    card.className = 'kc-pip-card';
    if (self) card.classList.add('is-self');
    else card.dataset.peerId = id;
    const choose = button(card, 'kc-select', '', 'Destacar câmera', () => {
      if (dock.dataset.layout === 'pip') {
        const ids = [...cards.keys()].filter(key => !hidden.has(key));
        select(ids[(ids.indexOf(primary) + 1) % ids.length]);
      } else if (dock.dataset.layout === 'focus' && id === primary) {
        card.classList.toggle('is-cover');
        previous = null;
        arrange();
      } else select(id);
    });
    const media = node(choose, self ? 'canvas' : 'img', 'kc-pip-img');
    if (!self) {
      media.alt = '';
      media.draggable = false;
    }
    const fit = node(choose, 'span', 'kc-fit');
    fit.setAttribute('aria-hidden', 'true');
    const name = node(choose, 'span', 'kc-pip-name');
    name.textContent = rawName;
    const close = button(card, 'kc-pip-hide', '×', 'Ocultar ' + rawName, () => {
      if (self) hideSelf();
      else {
        hidden.add(id);
        card.remove();
        arrange();
      }
    });
    const entry = { card, choose, name, media, close, fit };
    cards.set(id, entry);
    // O primeiro amigo ocupa o destaque até que alguém seja fixado por toque.
    if (!self && primary === local && !pinned) primary = id;
    arrange();
    return entry;
  }
  function remove(id) {
    const old = cards.get(id);
    old?.card.remove();
    cards.delete(id);
    if (old) arrange();
  }

  function arrange() {
    if (destroyed) return;
    const captured = !!(ctx.controlsBusy?.() || ctx.isInputCaptured?.());
    const busy = captured || ctx.videoActive?.() || ctx.camStageBusy?.() || ctx.stageUnavailable?.();
    const visible = [...cards.keys()].filter(id => !hidden.has(id));
    const n = visible.length;
    if (!visible.includes(primary)) {
      primary = visible.find(key => key !== local) ?? visible[0];
      pinned = false;
    }
    if (!cards.size && !broadcasting) minimized = false;
    const pip = Boolean(minimized || busy || !n);
    if (pip && fullscreen.open) exitFullscreen();
    const layout = pip ? 'pip' : gridMode && n > 1 ? 'grid' : 'focus';
    // A sala chama refresh também para voz e telemetria. Não refaça a árvore a cada amostra.
    const next = [layout, primary, captured, Boolean(busy), broadcasting, fullscreen.open, ...visible.map(id => cards.get(id))];
    if (previous?.length === next.length && next.every((value, i) => value === previous[i])) return;
    previous = next;
    dock.hidden = !n && !broadcasting;
    dock.classList.toggle('kc-passive', captured);
    if (dock.dataset.layout !== layout) {
      dock.dataset.layout = layout;
      if (!pip) {
        dock.style.left = '';
        dock.style.top = '';
        dock.style.right = '';
        dock.style.bottom = '';
      } else move();
    }
    count.textContent = n > 1 ? n + ' câmeras' : 'Câmera';
    settings.hidden = pip;
    stopButton.hidden = !broadcasting;
    stopButton.textContent = pip ? 'Parar' : 'Desligar';
    grid.hidden = pip || n < 2;
    grid.textContent = layout === 'grid' ? 'Foco' : 'Grade';
    describe(grid, layout === 'grid' ? 'Uma câmera em destaque' : 'Mostrar todas as câmeras');
    minimize.hidden = !!busy || !n;
    minimize.textContent = pip ? '↗' : '−';
    describe(minimize, pip ? 'Ampliar câmeras' : 'Minimizar câmeras');
    expand.hidden = pip;
    expand.textContent = fullscreen.open ? '↙' : '⛶';
    describe(expand, fullscreen.open ? 'Sair da tela cheia' : 'Tela cheia');
    grip.hidden = !pip;
    count.hidden = pip;
    main.hidden = !n;
    strip.hidden = pip || layout === 'grid' || n < 2;
    main.style.setProperty('--kc-cols', String(Math.ceil(Math.sqrt(n))));
    for (const id of visible) {
      const { card, choose, name, close, fit } = cards.get(id);
      const focused = primary === id;
      const target = focused || layout === 'grid' ? main : strip;
      if (card.parentNode !== target) target.append(card);
      card.classList.toggle('is-primary', focused);
      choose.setAttribute('aria-pressed', String(focused && layout !== 'grid'));
      const mainView = focused && layout === 'focus';
      fit.hidden = !mainView;
      const action = card.classList.contains('is-cover') ? 'Encaixar' : 'Preencher';
      fit.textContent = action;
      const label = mainView ? action : pip && n > 1 ? 'Trocar câmera' : 'Destacar';
      describe(choose, label + ' · ' + name.textContent);
      describe(close, id === local ? 'Ocultar minha prévia sem parar o envio' : 'Ocultar ' + name.textContent);
    }
  }

  return {
    create, remove, arrange, hidden,
    get fullscreen() { return fullscreen.open; },
    showSelf(active, visible) {
      broadcasting = active;
      if (!active || !visible) remove(local);
      else if (!cards.has(local)) create(local, 'Você');
      arrange();
      return cards.get(local)?.media;
    },
    rename(id, name, speaking) {
      const entry = cards.get(id);
      if (!entry) return;
      if (entry.name.textContent !== name) {
        previous = null;
        entry.name.textContent = name;
      }
      entry.card.classList.toggle('is-speaking', speaking);
    },
    back() {
      if (dock.hidden || dock.dataset.layout === 'pip') return false;
      if (fullscreen.open) exitFullscreen();
      else minimized = true;
      arrange();
      return true;
    },
    destroy() {
      destroyed = true;
      observer.disconnect();
      exitFullscreen();
      fullscreen.remove();
      cards.clear();
      hidden.clear();
      dock.remove();
    },
  };
}
