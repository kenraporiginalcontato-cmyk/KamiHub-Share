// Feature #2 — Filtro de Nitidez & Melhoria Visual ao Vivo + Diálogo Unificado "Tela, Split-Screen & Nitidez"
// Filtros SVG GPU (<feConvolveMatrix>) + ajustes de cor/contraste 100% no navegador (zero CPU no host).

export const ENHANCER_DEFAULTS = Object.freeze({
  sharpen: 'off', // 'off' | 'soft' | 'strong'
  darkBoost: false,
  vivid: false,
  warm: false,
});

const SVG_NS = 'http://www.w3.org/2000/svg';
const FX_SVG_ID = 'kh-video-fx-svg';

function normalizeConfig(raw) {
  const sharpen = raw?.sharpen === 'soft' || raw?.sharpen === 'strong' ? raw.sharpen : 'off';
  return {
    sharpen,
    darkBoost: Boolean(raw?.darkBoost),
    vivid: Boolean(raw?.vivid),
    warm: Boolean(raw?.warm),
  };
}

/**
 * Monta a string CSS de `filter` para `<video>` a partir da configuração do usuário.
 * Retorna `''` quando tudo está desligado (zero pass extra na GPU).
 */
export function buildVideoFilterCss(cfg = ENHANCER_DEFAULTS) {
  const c = normalizeConfig(cfg);
  const parts = [];
  if (c.sharpen === 'soft') {
    parts.push('url(#kh-sharpen-soft)');
  } else if (c.sharpen === 'strong') {
    parts.push('url(#kh-sharpen-strong)');
  }
  if (c.darkBoost) {
    parts.push('brightness(1.16) contrast(1.06)');
  }
  if (c.vivid) {
    parts.push('saturate(1.28) contrast(1.05)');
  }
  if (c.warm) {
    parts.push('sepia(0.18) saturate(1.08)');
  }
  return parts.join(' ');
}

function ensureSvgFilters() {
  if (typeof document === 'undefined') return null;
  const existing = document.getElementById(FX_SVG_ID);
  if (existing) return existing;

  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.id = FX_SVG_ID;
  svg.setAttribute('width', '0');
  svg.setAttribute('height', '0');
  svg.setAttribute('aria-hidden', 'true');
  svg.style.position = 'absolute';
  svg.style.width = '0';
  svg.style.height = '0';
  svg.style.pointerEvents = 'none';
  svg.style.overflow = 'hidden';

  const defs = document.createElementNS(SVG_NS, 'defs');

  const filterSpecs = [
    {
      id: 'kh-sharpen-soft',
      kernel: '0 -0.45 0 -0.45 2.8 -0.45 0 -0.45 0',
    },
    {
      id: 'kh-sharpen-strong',
      kernel: '0 -0.85 0 -0.85 4.4 -0.85 0 -0.85 0',
    },
  ];

  for (const spec of filterSpecs) {
    const filter = document.createElementNS(SVG_NS, 'filter');
    filter.id = spec.id;
    filter.setAttribute('color-interpolation-filters', 'sRGB');

    const conv = document.createElementNS(SVG_NS, 'feConvolveMatrix');
    conv.setAttribute('order', '3');
    conv.setAttribute('preserveAlpha', 'true');
    conv.setAttribute('kernelMatrix', spec.kernel);

    filter.append(conv);
    defs.append(filter);
  }

  svg.append(defs);
  const host = document.body || document.documentElement;
  if (host) host.append(svg);
  return svg;
}

function readStorage(key) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeStorage(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

function resolveVideos(getTargetVideos) {
  if (typeof getTargetVideos !== 'function') return [];
  const res = getTargetVideos();
  if (!res) return [];
  if (Array.isArray(res)) return res.filter(Boolean);
  if (typeof res[Symbol.iterator] === 'function' && typeof res !== 'string') {
    return Array.from(res).filter(Boolean);
  }
  return [res];
}

export function createViewerEnhancer({
  getTargetVideos = () => [],
  storageKey = 'kh.viewerFx.v1',
  notify = null,
} = {}) {
  let cfg = normalizeConfig(readStorage(storageKey) || ENHANCER_DEFAULTS);
  let activeDialog = null;
  let destroyed = false;
  const panelUpdaters = new Set();

  ensureSvgFilters();

  function persist() {
    writeStorage(storageKey, cfg);
  }

  function isActive() {
    return buildVideoFilterCss(cfg).length > 0;
  }

  function getConfig() {
    return { ...cfg };
  }

  function syncPanels() {
    const snap = getConfig();
    for (const fn of [...panelUpdaters]) {
      fn(snap);
    }
  }

  function apply() {
    if (destroyed) return '';
    ensureSvgFilters();
    const css = buildVideoFilterCss(cfg);
    for (const video of resolveVideos(getTargetVideos)) {
      if (video && video.style) {
        video.style.filter = css;
      }
    }
    syncPanels();
    return css;
  }

  function setConfig(patch = {}, { silent = true } = {}) {
    cfg = normalizeConfig({ ...cfg, ...patch });
    persist();
    apply();
    if (!silent) {
      notify?.(isActive() ? '✨ Filtros de imagem atualizados.' : '✨ Imagem original restaurada.');
    }
    return getConfig();
  }

  function applyPreset(name) {
    if (name === 're5-split') {
      cfg = normalizeConfig({
        sharpen: 'strong',
        vivid: true,
        darkBoost: false,
        warm: false,
      });
      persist();
      apply();
      notify?.('⚡ Combo Split/PS2 ativado (Nitidez Forte + Cores Vivas).');
      return getConfig();
    }
    if (name === 'night') {
      cfg = normalizeConfig({
        sharpen: 'soft',
        darkBoost: true,
        vivid: false,
        warm: false,
      });
      persist();
      apply();
      notify?.('🌙 Modo Escuro/Terror ativado.');
      return getConfig();
    }
    if (name === 'cinema') {
      cfg = normalizeConfig({
        sharpen: 'soft',
        darkBoost: false,
        vivid: false,
        warm: true,
      });
      persist();
      apply();
      notify?.('🎬 Modo Cinema Quente ativado.');
      return getConfig();
    }
    if (name === 'off' || name === 'reset') {
      return reset();
    }
    return getConfig();
  }

  function reset({ silent = false } = {}) {
    cfg = normalizeConfig(ENHANCER_DEFAULTS);
    persist();
    apply();
    if (!silent) notify?.('✨ Filtros visuais restaurados ao original.');
    return getConfig();
  }

  // -------------------- Painel 16-bit de Nitidez & Imagem --------------------

  function buildPanel() {
    const root = document.createElement('section');
    root.className = 'kh-vx-panel';
    root.setAttribute('aria-label', 'Nitidez e melhoria visual ao vivo');

    const intro = document.createElement('p');
    intro.className = 'kh-vx-intro';
    intro.textContent = 'Realce a nitidez em tempo real na sua tela — ótimo para jogos PS2, split-screen ou cenas escuras.';

    // Seletor de Nitidez: Off / Leve / Forte
    const sharpBlock = document.createElement('div');
    sharpBlock.className = 'kh-vx-block';

    const sharpTitle = document.createElement('div');
    sharpTitle.className = 'kh-vx-section-title';
    sharpTitle.textContent = 'Nitidez (GPU Ao Vivo)';

    const sharpSeg = document.createElement('div');
    sharpSeg.className = 'kh-vx-seg';
    sharpSeg.setAttribute('role', 'group');
    sharpSeg.setAttribute('aria-label', 'Nível de nitidez');

    const sharpOptions = [
      { id: 'off', label: 'Off' },
      { id: 'soft', label: 'Leve' },
      { id: 'strong', label: 'Forte' },
    ];
    const sharpButtons = new Map();

    for (const opt of sharpOptions) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'kh-vx-seg-btn';
      btn.dataset.sharpen = opt.id;
      btn.textContent = opt.label;
      btn.setAttribute('aria-pressed', 'false');
      btn.addEventListener('click', () => {
        setConfig({ sharpen: opt.id });
      });
      sharpButtons.set(opt.id, btn);
      sharpSeg.append(btn);
    }

    sharpBlock.append(sharpTitle, sharpSeg);

    // Toggles de imagem
    const togglesWrap = document.createElement('div');
    togglesWrap.className = 'kh-vx-toggles';

    const toggleDefs = [
      {
        key: 'darkBoost',
        title: 'Clarear Escuros',
        hint: 'Ilumina sombras sem estourar áreas claras (+16% brilho)',
      },
      {
        key: 'vivid',
        title: 'Cores Vivas',
        hint: 'Realça cores e contraste (+28% saturação)',
      },
      {
        key: 'warm',
        title: 'Luz Quente',
        hint: 'Conforto visual para maratonas noturnas',
      },
    ];

    const checkboxes = new Map();

    for (const def of toggleDefs) {
      const label = document.createElement('label');
      label.className = 'kh-vx-toggle-row';

      const info = document.createElement('span');
      info.className = 'kh-vx-toggle-info';

      const title = document.createElement('strong');
      title.className = 'kh-vx-toggle-title';
      title.textContent = def.title;

      const hint = document.createElement('span');
      hint.className = 'kh-vx-toggle-hint';
      hint.textContent = def.hint;

      info.append(title, hint);

      const input = document.createElement('input');
      input.type = 'checkbox';
      input.className = 'kh-vx-check';
      input.addEventListener('change', () => {
        setConfig({ [def.key]: input.checked });
      });

      const pill = document.createElement('span');
      pill.className = 'kh-vx-switch-pill';
      pill.setAttribute('aria-hidden', 'true');

      checkboxes.set(def.key, { input, pill, label });
      label.append(info, input, pill);
      togglesWrap.append(label);
    }

    // Ações rápidas
    const actions = document.createElement('div');
    actions.className = 'kh-vx-actions';

    const comboBtn = document.createElement('button');
    comboBtn.type = 'button';
    comboBtn.className = 'kh-vx-btn is-primary';
    comboBtn.textContent = '⚡ Combo Split/PS2';
    comboBtn.title = 'Ativa Nitidez Forte + Cores Vivas em 1 toque';
    comboBtn.addEventListener('click', () => applyPreset('re5-split'));

    const resetBtn = document.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'kh-vx-btn';
    resetBtn.textContent = '↺ Restaurar';
    resetBtn.addEventListener('click', () => reset());

    actions.append(comboBtn, resetBtn);
    root.append(intro, sharpBlock, togglesWrap, actions);

    function sync(snap) {
      for (const [id, btn] of sharpButtons.entries()) {
        const on = snap.sharpen === id;
        btn.classList.toggle('is-active', on);
        btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      }
      for (const [key, ctrl] of checkboxes.entries()) {
        const on = Boolean(snap[key]);
        ctrl.input.checked = on;
        ctrl.pill.textContent = on ? 'ON' : 'OFF';
        ctrl.label.classList.toggle('is-on', on);
      }
      const active = buildVideoFilterCss(snap).length > 0;
      resetBtn.disabled = !active;
    }

    sync(getConfig());
    panelUpdaters.add(sync);
    return root;
  }

  function buildPointerLockFallbackPanel(pointerLock) {
    const wrap = document.createElement('section');
    wrap.className = 'kh-vx-panel';
    wrap.setAttribute('aria-label', 'Trava 3D do mouse');

    const intro = document.createElement('p');
    intro.className = 'kh-vx-intro';
    intro.textContent = 'Trava o mouse dentro do vídeo para jogos 3D/FPS sem bater nas bordas. Aperte ESC para soltar a qualquer momento.';

    const status = document.createElement('div');
    status.className = 'kh-vx-pl-status';

    const lockBtn = document.createElement('button');
    lockBtn.type = 'button';
    lockBtn.className = 'kh-vx-btn is-primary';
    lockBtn.addEventListener('click', () => {
      if (pointerLock.isLocked?.()) {
        pointerLock.releaseLock?.();
      } else {
        closeDialog();
        pointerLock.requestLock?.();
      }
      refresh();
    });

    const sensRow = document.createElement('div');
    sensRow.className = 'kh-vx-block';

    const sensTitle = document.createElement('div');
    sensTitle.className = 'kh-vx-section-title';
    sensTitle.textContent = 'Sensibilidade da Câmera 3D';

    const sliderWrap = document.createElement('div');
    sliderWrap.className = 'kh-vx-slider-row';

    const range = document.createElement('input');
    range.type = 'range';
    range.className = 'kh-vx-range';
    range.min = '0.25';
    range.max = '3.0';
    range.step = '0.05';
    range.setAttribute('aria-label', 'Sensibilidade do mouse na Trava 3D');

    const valEl = document.createElement('span');
    valEl.className = 'kh-vx-slider-val';

    range.addEventListener('input', () => {
      pointerLock.setScale?.(Number(range.value));
      refresh();
    });

    sliderWrap.append(range, valEl);
    sensRow.append(sensTitle, sliderWrap);

    function refresh() {
      const can = pointerLock.canLock ? Boolean(pointerLock.canLock()) : true;
      const locked = Boolean(pointerLock.isLocked?.());
      const scale = Number.isFinite(pointerLock.getScale?.()) ? pointerLock.getScale() : 1;
      range.value = String(scale);
      valEl.textContent = `${scale.toFixed(2)}×`;
      lockBtn.disabled = !can && !locked;
      lockBtn.textContent = locked ? '🔓 Soltar Trava 3D' : '🎯 Ativar Trava 3D';
      status.textContent = locked
        ? 'Trava 3D ativa agora · aperte ESC para liberar o cursor.'
        : can
          ? 'Permissão de Mouse + Teclado liberada pelo Host.'
          : 'Peça ao Host para liberar Mouse + Teclado para ativar a Trava 3D.';
    }

    refresh();
    wrap.append(intro, status, sensRow, lockBtn);
    return wrap;
  }

  // -------------------- Diálogo Unificado 16-bit --------------------

  function closeDialog() {
    if (!activeDialog) return;
    const dlg = activeDialog;
    activeDialog = null;
    try {
      if (dlg.open && typeof dlg.close === 'function') dlg.close();
    } catch {}
    dlg.remove();
  }

  function openDialog({ splitCrop = null, perfHud = null, wakeOled = null, pointerLock = null, hudLoupe = null, desktopPip = null, initialTab = null } = {}) {
    if (typeof document === 'undefined') return null;
    closeDialog();

    const dialog = document.createElement('dialog');
    dialog.className = 'kh-vx-dialog';
    dialog.setAttribute('aria-label', 'Tela, Split-Screen e Nitidez');

    const head = document.createElement('header');
    head.className = 'kh-vx-head';

    const title = document.createElement('h2');
    title.className = 'kh-vx-title';
    title.textContent = '✂ Tela, Split-Screen & Nitidez';

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'kh-vx-close';
    closeBtn.textContent = '×';
    closeBtn.title = 'Fechar';
    closeBtn.setAttribute('aria-label', 'Fechar diálogo de tela e nitidez');
    closeBtn.addEventListener('click', () => closeDialog());

    head.append(title, closeBtn);

    const tabs = [];
    if (splitCrop && typeof splitCrop.buildPanel === 'function') {
      tabs.push({
        id: 'split',
        label: '✂ Recorte Split-Screen',
        build: () => splitCrop.buildPanel(),
      });
    }

    tabs.push({
      id: 'fx',
      label: '✨ Nitidez & Imagem',
      build: () => buildPanel(),
    });

    if (hudLoupe && typeof hudLoupe.buildPanel === 'function') {
      tabs.push({
        id: 'loupe',
        label: '🔍 Espelho HUD',
        build: () => hudLoupe.buildPanel(),
      });
    }

    if (perfHud || wakeOled || desktopPip) {
      tabs.push({
        id: 'hud',
        label: '📊 Mini-HUD & OLED',
        build: () => {
          const wrap = document.createElement('section');
          wrap.className = 'kh-vx-panel';
          wrap.setAttribute('aria-label', 'Mini-HUD de Performance e Economia OLED');
          const intro = document.createElement('p');
          intro.className = 'kh-vx-intro';
          intro.textContent = 'Acompanhe FPS/ping sem poluir a tela, proteja telas OLED ou solte o vídeo em Janela Flutuante PiP.';
          wrap.append(intro);
          if (perfHud && typeof perfHud.buildToggleRow === 'function') {
            wrap.append(perfHud.buildToggleRow());
          }
          if (wakeOled && typeof wakeOled.buildToggleRow === 'function') {
            wrap.append(wakeOled.buildToggleRow());
          }
          if (desktopPip && typeof desktopPip.toggle === 'function') {
            const row = document.createElement('div');
            row.className = 'kh-vx-block';
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'kh-vx-btn';
            btn.textContent = desktopPip.isActive?.() ? '⧉ Sair da Janela Flutuante (PiP)' : '⧉ Abrir Janela Flutuante (PiP · Sempre no Topo)';
            btn.addEventListener('click', async () => {
              await desktopPip.toggle();
              btn.textContent = desktopPip.isActive?.() ? '⧉ Sair da Janela Flutuante (PiP)' : '⧉ Abrir Janela Flutuante (PiP · Sempre no Topo)';
            });
            row.append(btn);
            wrap.append(row);
          }
          return wrap;
        },
      });
    }

    if (pointerLock) {
      tabs.push({
        id: 'pointer',
        label: '🎯 Trava 3D',
        build: () =>
          typeof pointerLock.buildPanel === 'function'
            ? pointerLock.buildPanel({ closeDialog })
            : buildPointerLockFallbackPanel(pointerLock),
      });
    }

    const tabBar = document.createElement('div');
    tabBar.className = 'kh-vx-tabs';
    tabBar.setAttribute('role', 'tablist');

    const body = document.createElement('div');
    body.className = 'kh-vx-body';

    const tabButtons = new Map();
    const tabPanels = new Map();

    function selectTab(id) {
      for (const tab of tabs) {
        const active = tab.id === id;
        const btn = tabButtons.get(tab.id);
        const panel = tabPanels.get(tab.id);
        if (btn) {
          btn.classList.toggle('is-active', active);
          btn.setAttribute('aria-selected', active ? 'true' : 'false');
        }
        if (panel) {
          panel.hidden = !active;
        }
      }
    }

    for (const tab of tabs) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'kh-vx-tab';
      btn.setAttribute('role', 'tab');
      btn.textContent = tab.label;
      btn.addEventListener('click', () => selectTab(tab.id));
      tabButtons.set(tab.id, btn);
      tabBar.append(btn);

      const pane = document.createElement('div');
      pane.className = 'kh-vx-pane';
      pane.setAttribute('role', 'tabpanel');
      pane.append(tab.build());
      tabPanels.set(tab.id, pane);
      body.append(pane);
    }

    const firstId = initialTab && tabPanels.has(initialTab) ? initialTab : tabs[0]?.id;
    if (firstId) selectTab(firstId);

    dialog.append(head, tabBar, body);

    // Fechar ao clicar no backdrop escuro fora da moldura 16-bit
    dialog.addEventListener('click', (e) => {
      if (e.target === dialog) {
        closeDialog();
      }
    });
    dialog.addEventListener('close', () => {
      if (activeDialog === dialog) {
        activeDialog = null;
        dialog.remove();
      }
    });

    (document.body || document.documentElement).append(dialog);
    activeDialog = dialog;

    if (typeof dialog.showModal === 'function') {
      try {
        dialog.showModal();
      } catch {
        dialog.setAttribute('open', '');
      }
    } else {
      dialog.setAttribute('open', '');
    }

    return dialog;
  }

  function destroy() {
    destroyed = true;
    closeDialog();
    panelUpdaters.clear();
    for (const video of resolveVideos(getTargetVideos)) {
      if (video && video.style) {
        video.style.filter = '';
      }
    }
  }

  function getProfileSnapshot(splitCrop = null) {
    const sc = splitCrop && typeof splitCrop.getState === 'function' ? splitCrop.getState() : null;
    return {
      splitCrop: sc
        ? {
          preset: sc.preset || 'full',
          fillMode: sc.fillMode || 'contain',
          customRect: sc.customRect ? { ...sc.customRect } : null,
        }
        : null,
      filter: getConfig(),
    };
  }

  function applyProfileSnapshot(snap, splitCrop = null) {
    if (!snap || typeof snap !== 'object') return getProfileSnapshot(splitCrop);
    if (snap.filter && typeof snap.filter === 'object') {
      setConfig(snap.filter, { silent: true });
    } else if ('sharpen' in snap || 'darkBoost' in snap || 'vivid' in snap || 'warm' in snap) {
      setConfig(snap, { silent: true });
    }
    if (splitCrop && snap.splitCrop) {
      if (typeof snap.splitCrop === 'string') {
        splitCrop.setPreset?.(snap.splitCrop, { silent: true });
      } else if (typeof snap.splitCrop === 'object') {
        if (typeof snap.splitCrop.fillMode === 'string') {
          splitCrop.setFillMode?.(snap.splitCrop.fillMode, { silent: true });
        }
        if (snap.splitCrop.preset === 'custom' && snap.splitCrop.customRect) {
          splitCrop.setCustomRect?.(snap.splitCrop.customRect, { silent: true });
        } else if (typeof snap.splitCrop.preset === 'string') {
          splitCrop.setPreset?.(snap.splitCrop.preset, { silent: true });
        }
      }
    }
    return getProfileSnapshot(splitCrop);
  }

  apply();

  return {
    apply,
    getConfig,
    setConfig,
    isActive,
    applyPreset,
    reset,
    getProfileSnapshot,
    applyProfileSnapshot,
    buildPanel,
    openDialog,
    closeDialog,
    destroy,
  };
}
