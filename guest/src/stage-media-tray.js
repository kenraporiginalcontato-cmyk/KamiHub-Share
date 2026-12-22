import { STICKERS, STAGE_TTLS } from './stage-media-overlay.js?v=190';

const stickerUrl = file => new URL(`../assets/stickers/${file}`, import.meta.url).href;
let catalog;

// O mesmo catálogo alimenta a gaveta e os cartões no palco. Nenhum nome de
// arquivo vem da sala. Um erro de leitura permite nova tentativa ao reabrir.
export function getStageStickers() {
  catalog ??= fetch(new URL('../assets/stickers/manifest.json?v=190', import.meta.url))
    .then(response => response.json())
    .then(({stickers}) => STICKERS.map(id => {
      const entry = stickers.find(s => s.id === id);
      if (!entry || entry.file !== `${id}.png` || entry.terrorFile !== `${id}-terror.png` ||
          !Number.isInteger(entry.frames) || entry.frames < 1 || entry.frames > 12 ||
          !Number.isFinite(entry.fps) || entry.fps < 1 || entry.fps > 24) {
        throw new Error('Catálogo de figurinhas inválido.');
      }
      return Object.freeze(entry);
    }))
    .catch(error => { catalog = null; throw error; });
  return catalog;
}

import { listStageMedia, removeStageMedia, saveStageMedia } from './stage-media-library.js?v=190';
import { MAX_BYTES } from './stage-media-wire.js?v=190';
import { createDigitalBoardPane } from './stage-digital-board.js?v=190';
import { createStickerCreatorPane } from './sticker-creator.js?v=190';
import { STAGE_FRAMES, STAGE_FRAME_META, normalizeStageFrame } from './stage-media-frames.js?v=190';
import { createStageTimerPane } from './stage-timer.js?v=190';
import { createStageDiceWheelPane } from './stage-dice-wheel.js?v=190';
import { createStickerMashupPane } from './sticker-mashup.js?v=190';

const tabs = [
  ['pack', '16-Bit Kami'],
  ['board', 'Painel'],
  ['create', 'Criar 16-bit'],
  ['extras', '🎲 Extras'],
  ['mine', 'Minhas'],
  ['upload', 'Colar / Arquivo'],
];
const sizes = {P:.14, M:.22, G:.36};
const searchKey = s => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
const byteLabel = n => n < 1024 ? `${n} B`
  : n < 1024 ** 2 ? `${Math.ceil(n / 1024)} KB`
  : n < 1024 ** 3 ? `${(n / 1024 ** 2).toLocaleString('pt-BR', {maximumFractionDigits:1})} MB`
  : `${(n / 1024 ** 3).toLocaleString('pt-BR', {maximumFractionDigits:1})} GB`;

function element(tag, className, text) {
  const el = document.createElement(tag);
  el.className = className;
  if (text != null) el.textContent = text;
  return el;
}

function button(className, text, click, label) {
  const el = element('button', className, text);
  el.type = 'button';
  if (label) {
    el.title = label;
    el.setAttribute('aria-label', label);
  }
  el.addEventListener('click', click);
  return el;
}

function art(file) {
  const img = element('img', 'smt-art');
  img.alt = '';
  img.draggable = false;
  img.src = stickerUrl(file);
  return img;
}

function sprite(entry) {
  const clip = element('span', 'smt-sprite');
  clip.style.setProperty('--frames', entry.frames);
  clip.style.setProperty('--duration', `${entry.frames / entry.fps}s`);
  const strip = art(entry.file);
  strip.style.setProperty('--terror-sheet', `url("${stickerUrl(entry.terrorFile)}")`);
  clip.append(strip);
  return clip;
}

export function createStageMediaTray({parent, onPick, onPaste, onNotice, onToggle, guest = false}) {
  const tray = element('section', 'stage-media-tray');
  tray.id = 'stage-media-tray';
  tray.hidden = true;
  tray.setAttribute('role', 'region');
  tray.setAttribute('aria-label', 'Figurinhas & Mídias');
  const head = element('header', 'smt-head');
  const icon = art('midias-colorido-2x.png');
  icon.style.setProperty('--terror-sheet', `url("${stickerUrl('midias-terror-2x.png')}")`);
  const exit = button('smt-close', '×', () => close(true), 'Fechar mídias (Esc)');
  exit.dataset.mediaClose = '';
  head.append(icon, element('h2', '', 'Figurinhas & Mídias'), exit);
  const nav = element('div', 'smt-tabs');
  nav.setAttribute('role', 'tablist');
  nav.setAttribute('aria-label', 'Origem da mídia');
  const pane = element('div', 'smt-pane');
  pane.id = 'stage-media-pane';
  pane.setAttribute('role', 'tabpanel');
  const foot = element('footer', 'smt-settings');
  tray.append(head, nav, pane, foot);
  // Fora do contexto de empilhamento do palco, a coluna de Pessoas não
  // atravessa a gaveta. Em tela cheia nativa, use o próprio elemento ativo.
  function mountTray() {
    const container = document.fullscreenElement?.contains(parent) ? document.fullscreenElement : document.body;
    if (tray.parentNode === container) return;
    const previous = document.activeElement;
    container.append(tray);
    if (tray.contains(previous)) previous.focus({preventScroll:true});
  }
  mountTray();

  let tab = 'pack', ttlMs = 10000, size = 'M', selectedFrame = 'none', extrasSub = 'timer';
  let policy = {enabled:true, allowPin:true, allowVideo:true, maxBytes:MAX_BYTES};
  let anchor, lifetime, drag, activePaneDestroy = null, generation = 0, choosing = false;
  const previews = new Map();

  function cleanupActivePane() {
    if (!activePaneDestroy) return;
    const fn = activePaneDestroy;
    activePaneDestroy = null;
    try { fn(); } catch {}
  }

  function setting(label, key, values, display, select) {
    const row = element('div', 'smt-choice');
    row.setAttribute('role', 'group');
    row.setAttribute('aria-label', label);
    row.append(element('span', '', label));
    for (const value of values) {
      const option = button('', display(value), () => {
        select(value);
        updateSettings();
      });
      option.dataset[key] = value;
      row.append(option);
    }
    foot.append(row);
  }
  setting('Duração', 'mediaTtl', STAGE_TTLS, n => n ? `${n / 1000}s` : 'Fixo', n => { ttlMs = n; });
  setting('Tamanho', 'mediaSize', Object.keys(sizes), key => key, key => { size = key; });

  function updateSettings() {
    if (!policy.allowPin && !ttlMs) ttlMs = 10000;
    for (const el of foot.querySelectorAll('button')) {
      const {mediaTtl, mediaSize} = el.dataset;
      el.setAttribute('aria-pressed', String(mediaSize ? size === mediaSize : ttlMs === Number(mediaTtl)));
      if (mediaTtl === '0') {
        el.disabled = !policy.allowPin;
        el.title = el.disabled ? 'O anfitrião desativou a fixação.' : 'Manter na tela até fechar';
      }
    }
  }
  updateSettings();

  for (const [key, text] of tabs) {
    const item = button('', guest && key === 'upload' ? 'Enviar / Colar' : text, () => show(key));
    item.dataset.mediaTab = key;
    item.id = `stage-media-tab-${key}`;
    item.setAttribute('role', 'tab');
    item.setAttribute('aria-controls', pane.id);
    nav.append(item);
  }
  nav.addEventListener('keydown', event => {
    const index = tabs.findIndex(([key]) => key === tab);
    const target = {ArrowLeft:index - 1, ArrowRight:index + 1, Home:0, End:tabs.length - 1}[event.key];
    if (target == null) return;
    event.preventDefault();
    show(tabs[(target + tabs.length) % tabs.length][0]);
    nav.querySelector('[aria-selected="true"]').focus();
  });

  function pick(source) {
    if (tray.hidden || !policy.enabled) return;
    close();
    onPick(source);
  }

  function pickButton(source, title) {
    const el = button('smt-pick', '', () => pick(source), `Enviar ${title}`);
    el.draggable = !guest || !navigator.maxTouchPoints;
    el.addEventListener('dragstart', event => {
      if (!event.dataTransfer || !policy.enabled || el.disabled) return event.preventDefault();
      event.dataTransfer.effectAllowed = 'copy';
      event.dataTransfer.setData('application/x-kamihub-stage-media', '1');
      drag = source;
      // O Chromium precisa capturar a miniatura antes de liberar o alvo sob a gaveta.
      requestAnimationFrame(() => {
        if (drag === source) tray.classList.add('is-dragging');
      });
    });
    el.addEventListener('dragend', endDrag);
    return el;
  }

  function endDrag() {
    drag = null;
    tray.classList.remove('is-dragging');
  }

  function showPack(stickers) {
    const grid = element('div', 'smt-pack');
    const tip = guest ? 'Escolha uma figurinha e toque no vídeo.' : 'Clique para mirar ou arraste até o vídeo.';
    const hint = element('div', 'smt-hint', tip);
    for (const entry of stickers) {
      const el = pickButton({sourceKind:'pack', packId:entry.id}, entry.label);
      el.dataset.packId = entry.id;
      el.append(sprite(entry));
      el.onmouseenter = el.onfocus = () => { hint.textContent = entry.label; };
      el.onmouseleave = el.onblur = () => { hint.textContent = tip; };
      grid.append(el);
    }
    const add = button('smt-add', '+', () => show('upload'), 'Colar ou escolher um arquivo');
    grid.append(add);
    pane.replaceChildren(grid, hint);
  }

  function releasePreviews() {
    for (const [media, url] of previews) {
      if (media.tagName === 'VIDEO') media.pause();
      media.removeAttribute('src');
      if (media.tagName === 'VIDEO') media.load();
      URL.revokeObjectURL(url);
    }
    previews.clear();
  }

  function preview(blob) {
    const video = blob.type.startsWith('video/');
    const media = element(video ? 'video' : 'img', 'smt-preview');
    if (video) {
      media.muted = media.playsInline = media.loop = true;
      media.preload = 'metadata';
    } else {
      media.alt = '';
    }
    media.draggable = false;
    const url = URL.createObjectURL(blob);
    previews.set(media, url);
    media.src = url;
    return media;
  }

  function favorite(entry, remove) {
    const {id, blob, title, sticker, rot = 0, flipX = false} = entry;
    const card = element('div', 'smt-favorite');
    const source = blob ? {blob, title, rot, flipX} : {sourceKind:'pack', packId:entry.packId, rot, flipX};
    const el = pickButton(source, title);
    el.dataset.mediaSend = id;
    const art = sticker ? sprite(sticker) : preview(blob);
    if (rot || flipX) {
      art.style.transform = `${rot ? `rotate(${rot}deg)` : ''}${flipX ? ' scaleX(-1)' : ''}`.trim();
    }
    if (blob?.type.startsWith('video/')) {
      el.disabled = !policy.allowVideo;
      if (el.disabled) el.title = 'O anfitrião desativou os vídeos.';
      el.onmouseenter = el.onfocus = () => {
        if (!matchMedia('(prefers-reduced-motion: reduce)').matches) art.play().catch(() => {});
      };
      el.onmouseleave = el.onblur = () => art.pause();
    }
    el.append(art, element('span', 'smt-title', title));
    const trash = button('smt-delete', '×', remove, `Remover ${title} de Minhas`);
    trash.dataset.mediaRemove = id;
    card.append(el, trash);
    return card;
  }

  function showMine(entries, stickers, epoch) {
    const tools = element('div', 'smt-tools');
    const search = element('input', 'smt-search');
    search.type = 'search';
    search.placeholder = 'Buscar por título';
    search.setAttribute('aria-label', search.placeholder);
    search.maxLength = 80;
    search.dataset.mediaSearch = '';
    const usage = element('span', 'smt-usage');
    usage.dataset.mediaUsage = '';
    usage.setAttribute('role', 'status');
    tools.append(search, usage);
    const grid = element('div', 'smt-library');
    const pages = element('div', 'smt-pages');
    pane.replaceChildren(tools, grid, pages);
    let page = 0;
    const perPage = 6;
    for (const entry of entries) {
      entry.sticker = stickers.find(s => s.id === entry.packId);
      entry.title = entry.sticker?.label ?? entry.title ?? entry.packId;
    }
    async function remove(entry) {
      try {
        await removeStageMedia(entry.id);
        if (generation !== epoch) return;
        entries = entries.filter(e => e.id !== entry.id);
        render();
      } catch {
        onNotice('Não foi possível remover a mídia deste dispositivo.');
      }
    }
    function render() {
      releasePreviews();
      grid.replaceChildren();
      pages.replaceChildren();
      const bytes = entries.reduce((n, e) => n + (e.blob?.size ?? 0), 0);
      usage.textContent = `${entries.length} ${entries.length === 1 ? 'item' : 'itens'} · ${byteLabel(bytes)}`;
      usage.title = 'Espaço usado pelos arquivos neste dispositivo. Figurinhas Kami já vêm no app.';
      const filter = searchKey(search.value);
      const found = entries.filter(e => searchKey(e.title).includes(filter));
      const total = Math.ceil(found.length / perPage);
      page = Math.max(0, Math.min(page, total - 1));
      for (const entry of found.slice(page * perPage, (page + 1) * perPage)) {
        grid.append(favorite(entry, () => remove(entry)));
      }
      if (!found.length) {
        const empty = element('div', 'smt-empty');
        if (entries.length) {
          empty.textContent = 'Nenhum título encontrado.';
        } else {
          empty.append(art('midias-dourado-2x.png'), element('strong', '', 'Guarde seus favoritos aqui'),
            element('span', '', 'Use ★ na mídia que aparece no vídeo para salvar neste dispositivo.'));
        }
        grid.append(empty);
      }
      if (total > 1) {
        const prev = button('', '‹', () => { page--; render(); }, 'Página anterior');
        const next = button('', '›', () => { page++; render(); }, 'Próxima página');
        prev.disabled = page === 0;
        next.disabled = page + 1 === total;
        pages.append(prev, element('span', '', `${page + 1} / ${total}`), next);
      }
    }
    search.oninput = () => { page = 0; render(); };
    render();
  }

  function fromFiles(files) {
    if (files?.length !== 1) return onNotice('Escolha um arquivo por vez.');
    const blob = files[0];
    pick({blob, title:blob.name, frame:normalizeStageFrame(selectedFrame)});
  }

  function showUpload() {
    const drop = element('div', 'smt-drop');
    drop.dataset.mediaDrop = '';
    const file = element('input', '');
    file.type = 'file';
    file.hidden = true;
    file.dataset.mediaFile = '';
    file.accept = 'image/png,image/jpeg,image/webp,image/gif' + (policy.allowVideo ? ',video/mp4,video/webm' : '');
    file.oncancel = () => { choosing = false; };
    file.onchange = () => {
      function ready() {
        if (document.hidden) return;
        document.removeEventListener('visibilitychange', ready);
        if (!tray.contains(file)) return;
        choosing = false;
        const files = [...file.files];
        file.value = '';
        if (files.length) fromFiles(files);
      }
      if (document.hidden && tray.contains(file)) {
        document.addEventListener('visibilitychange', ready, {signal:lifetime.signal});
      } else ready();
    };
    // Chips de Moldura 16-bit em 1 clique para estampar imediatamente no envio
    const frameBar = element('div', 'smt-frame-bar');
    frameBar.append(element('span', 'smt-frame-label', '🖼 Moldura 16-bit ao enviar:'));
    const frameChips = element('div', 'smt-frame-chips');
    frameChips.setAttribute('role', 'group');
    frameChips.setAttribute('aria-label', 'Moldura 16-bit para a foto ou print');
    const chipBtns = new Map();
    function syncFrameChips() {
      for (const [id, b] of chipBtns) b.setAttribute('aria-pressed', String(selectedFrame === id));
    }
    for (const id of STAGE_FRAMES) {
      const meta = STAGE_FRAME_META[id];
      const chip = button('smt-frame-chip', `${meta.icon} ${meta.shortLabel}`, () => {
        selectedFrame = id;
        syncFrameChips();
      }, `Moldura: ${meta.label}`);
      chip.dataset.frameChip = id;
      chipBtns.set(id, chip);
      frameChips.append(chip);
    }
    syncFrameChips();
    frameBar.append(frameChips);

    const choose = button('smt-choose', policy.allowVideo ? 'Escolher imagem, GIF ou vídeo' : 'Escolher imagem ou GIF', () => {
      choosing = true;
      file.click();
    });
    choose.dataset.mediaChoose = '';
    const paste = button('smt-paste', guest ? '📋 Colar da Área de Transferência' : 'Colar print ou mídia', onPaste);
    if (!guest) paste.append(element('kbd', '', 'Ctrl+V'));
    paste.dataset.mediaPaste = '';
    const video = policy.allowVideo ? ' · MP4 e WebM' : '';
    drop.append(art('midias-dourado-2x.png'), element('strong', '', guest ? 'Envie uma mídia para a tela' : 'Arraste um arquivo até aqui'),
      element('span', '', `PNG, JPG, WebP e GIF${video}`),
      element('span', '', `Até ${byteLabel(policy.maxBytes)} por arquivo · GIF até ${byteLabel(Math.min(policy.maxBytes, 64 * 1024 ** 2))}`));
    pane.replaceChildren(drop, frameBar, choose, paste, file);
  }

  function showExtras() {
    const wrap = element('div', 'smt-extras-wrap');
    const subNav = element('div', 'smt-extras-subtabs');
    subNav.setAttribute('role', 'tablist');
    subNav.setAttribute('aria-label', 'Ferramentas extras do palco');
    const body = element('div', 'smt-extras-body');
    const subDefs = [
      ['timer', '⏱ Cronômetro'],
      ['rng', '🎲 Dado & Roleta'],
      ['mashup', '🧩 Fusão 2×'],
    ];
    const subBtns = new Map();
    let subDestroy = null;

    function clearSub() {
      if (!subDestroy) return;
      const fn = subDestroy;
      subDestroy = null;
      try { fn(); } catch {}
    }

    function openSub(subKey) {
      clearSub();
      extrasSub = subKey;
      for (const [id, b] of subBtns) b.setAttribute('aria-selected', String(id === subKey));
      let subPane = null;
      if (subKey === 'timer') {
        subPane = createStageTimerPane({
          onPlace: ({ blob, widget, title, aspect, ttlMs: itemTtl }) => {
            pick({ blob, widget, aspect, title: title || 'Cronômetro', ttlMs: itemTtl ?? 0 });
          },
          onNotice,
        });
      } else if (subKey === 'rng') {
        subPane = createStageDiceWheelPane({
          onPlace: ({ blob, widget, title, aspect, ttlMs: itemTtl }) => {
            pick({ blob, widget, aspect, title: title || 'Dado & Roleta', ttlMs: itemTtl ?? 0 });
          },
          onNotice,
        });
      } else {
        subPane = createStickerMashupPane({
          onPlace: ({ blob, title }) => {
            pick({ blob, title: title || 'Fusão 16-bit' });
          },
          onSaveSticker: async ({ blob, title }) => {
            try {
              const { sha256Hex } = await import('./stage-media-wire.js?v=190');
              const sha256 = await sha256Hex(blob);
              await save({ sourceKind: 'blob', sha256, mime: 'image/png', author: 'Você', rot: 0, flipX: false }, blob, title || 'Fusão 16-bit');
            } catch {
              onNotice('Não foi possível salvar a fusão em Minhas.');
            }
          },
          listSavedStickers: async () => {
            const [saved, pack] = await Promise.all([
              listStageMedia().catch(() => []),
              getStageStickers().catch(() => []),
            ]);
            const fromPack = pack.map((s) => ({
              title: s.label,
              stickerUrl: stickerUrl(s.preview || s.file),
              frames: s.preview ? 1 : s.frames,
            }));
            return [...saved, ...fromPack];
          },
          onNotice,
        });
      }
      if (subPane) {
        body.replaceChildren(subPane);
        if (typeof subPane.destroy === 'function') subDestroy = () => subPane.destroy();
      }
    }

    for (const [id, text] of subDefs) {
      const btn = button('smt-extras-subtab', text, () => openSub(id));
      btn.setAttribute('role', 'tab');
      btn.dataset.extrasSub = id;
      subBtns.set(id, btn);
      subNav.append(btn);
    }
    wrap.append(subNav, body);
    pane.replaceChildren(wrap);
    openSub(extrasSub);
    activePaneDestroy = clearSub;
  }

  tray.addEventListener('dragover', event => {
    if (!event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = 'copy';
    tray.classList.add('is-receiving');
  });
  tray.addEventListener('dragleave', event => {
    if (!tray.contains(event.relatedTarget)) tray.classList.remove('is-receiving');
  });
  tray.addEventListener('drop', event => {
    event.preventDefault();
    event.stopPropagation();
    tray.classList.remove('is-receiving');
    if (!drag && event.dataTransfer?.files.length) fromFiles(event.dataTransfer.files);
  });

  async function show(key) {
    const epoch = ++generation;
    choosing = false;
    tab = key;
    endDrag();
    cleanupActivePane();
    releasePreviews();
    for (const item of nav.children) {
      const active = item.dataset.mediaTab === key;
      item.setAttribute('aria-selected', String(active));
      item.tabIndex = active ? 0 : -1;
      if (active) pane.setAttribute('aria-labelledby', item.id);
    }
    pane.dataset.view = key;
    pane.scrollTop = 0;
    if (key === 'upload') return showUpload();
    if (key === 'extras') return showExtras();
    if (key === 'board') {
      const boardPane = createDigitalBoardPane({
        onPlace: ({ blob, spec, title, widget, aspect }) => {
          pick({ blob, title: title || 'Painel Digital', boardSpec: spec, widget: widget || null, aspect, ttlMs: 0 });
        },
        onSave: async ({ blob, spec, title }) => {
          try {
            const { sha256Hex } = await import('./stage-media-wire.js?v=190');
            const sha256 = await sha256Hex(blob);
            await save({ sourceKind: 'blob', sha256, mime: 'image/png', author: 'Você', rot: 0, flipX: false }, blob, title || 'Painel Digital');
          } catch {
            onNotice('Não foi possível salvar o painel em Minhas.');
          }
        },
        onNotice,
      });
      if (boardPane) {
        pane.replaceChildren(boardPane);
        if (typeof boardPane.destroy === 'function') activePaneDestroy = () => boardPane.destroy();
      }
      return;
    }
    if (key === 'create') {
      const creatorPane = createStickerCreatorPane({
        onPlace: ({ blob, title }) => {
          pick({ blob, title: title || 'Figurinha 16-bit' });
        },
        onSave: async ({ blob, title }) => {
          try {
            const { sha256Hex } = await import('./stage-media-wire.js?v=190');
            const sha256 = await sha256Hex(blob);
            await save({ sourceKind: 'blob', sha256, mime: 'image/png', author: 'Você', rot: 0, flipX: false }, blob, title || 'Figurinha 16-bit');
          } catch {
            onNotice('Não foi possível salvar a figurinha em Minhas.');
          }
        },
        onNotice,
      });
      if (creatorPane) pane.replaceChildren(creatorPane);
      return;
    }
    pane.replaceChildren(element('div', 'smt-empty', 'Carregando…'));
    try {
      if (key === 'pack') {
        const stickers = await getStageStickers();
        if (generation === epoch) showPack(stickers);
      } else {
        const [entries, stickers] = await Promise.all([listStageMedia(), getStageStickers()]);
        if (generation === epoch) showMine(entries, stickers, epoch);
      }
    } catch {
      if (generation !== epoch) return;
      const text = key === 'pack' ? 'Não foi possível carregar as figurinhas.' : 'Não foi possível abrir seus favoritos.';
      const error = element('div', 'smt-empty', text);
      error.append(button('', 'Tentar de novo', () => show(key)));
      pane.replaceChildren(error);
    }
  }

  async function save(item, blob, title) {
    try {
      await saveStageMedia(item, blob, title);
      onNotice('Salvo em Minhas neste dispositivo.');
      if (!tray.hidden && tab === 'mine') show(tab);
      return true;
    } catch (error) {
      onNotice(error?.name === 'QuotaExceededError'
        ? 'Sem espaço. Remova uma mídia da aba Minhas e tente novamente.'
        : 'Não foi possível salvar a mídia neste dispositivo.');
      return false;
    }
  }

  function setPolicy(next) {
    const previous = policy;
    policy = {...policy, ...next};
    updateSettings();
    if (!policy.enabled) close();
    else if (!tray.hidden && (previous.allowVideo !== policy.allowVideo || previous.maxBytes !== policy.maxBytes)) show(tab);
  }

  function close(restoreFocus = false) {
    if (tray.hidden) return;
    tray.hidden = true;
    choosing = false;
    generation++;
    lifetime.abort();
    endDrag();
    cleanupActivePane();
    tray.classList.remove('is-receiving');
    releasePreviews();
    pane.replaceChildren();
    if (restoreFocus) anchor?.focus?.({preventScroll:true});
    anchor = null;
    onToggle?.(false);
  }

  function open(trigger) {
    if (!tray.hidden) return;
    if (!policy.enabled) return onNotice('O anfitrião bloqueou o envio de mídias.');
    mountTray();
    anchor = trigger;
    tray.hidden = false;
    lifetime = new AbortController();
    const {signal} = lifetime;
    document.addEventListener('fullscreenchange', mountTray, {signal});
    document.addEventListener('pointerdown', event => {
      if (!tray.contains(event.target) && !anchor?.contains(event.target)) close();
    }, {signal, capture:true});
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        close(true);
      }
    }, {signal, capture:true});
    window.addEventListener('pagehide', () => close(), {signal});
    show(tab);
    nav.querySelector('[aria-selected="true"]').focus({preventScroll:true});
    onToggle?.(true);
  }

  return {
    open, close, isOpen:() => !tray.hidden, isChoosing:()=>choosing,
    toggle:trigger => tray.hidden ? open(trigger) : close(),
    settings:() => ({ttlMs, wNorm:sizes[size], frame: tab === 'upload' ? normalizeStageFrame(selectedFrame) : 'none'}), setPolicy, save, dragged:() => drag,
    destroy() { close(); tray.remove(); },
  };
}
