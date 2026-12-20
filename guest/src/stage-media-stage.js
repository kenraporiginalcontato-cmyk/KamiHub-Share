// A camada só conhece o vídeo de fundo pela geometria. Bytes, prazos e
// autorização de cada ação pertencem ao StageMediaControl da sala.
import {
  clampStageMediaBounds, mapClientPointToStageMediaNorm, stageMediaRect, STAGE_TTLS, STICKERS,
} from './stage-media-overlay.js?v=152';
import { getStageStickers } from './stage-media-tray.js?v=152';

const clamp = (v, low, high) => Math.max(low, Math.min(v, high));
const stickerUrl = file => new URL(`../assets/stickers/${file}`, import.meta.url).href;
const px = v => Math.round(v * 100) / 100 + 'px';
const translate = (x, y) => `translate3d(${px(x)}, ${px(y)}, 0px)`;

function child(parent, tag, className, text) {
  const el = parent.ownerDocument.createElement(tag);
  el.className = className;
  if (text != null) el.textContent = text;
  parent.append(el);
  return el;
}

function label(btn, title, icon, pressed) {
  btn.title = title;
  btn.setAttribute('aria-label', title);
  if (icon) btn.firstChild.className = 'px-ico ico-' + icon;
  if (pressed != null) btn.setAttribute('aria-pressed', String(pressed));
}

function button(parent, action, title, icon, text) {
  const btn = child(parent, 'button', 'stage-media-button', text);
  btn.type = 'button';
  btn.dataset.action = action;
  if (icon) child(btn, 'span', 'px-ico').setAttribute('aria-hidden', 'true');
  label(btn, title, icon);
  return btn;
}

// Somente IDs do catálogo local ou blobs já inspecionados pelo codec.
// A troca de tema escolhe a folha no CSS, inclusive com a animação em pausa.
function mountMedia(parent, {packId, blob}, onNotice) {
  const frame = child(parent, 'div', 'stage-media-frame');
  frame.setAttribute('aria-hidden', 'true');
  if (packId) {
    const sprite = child(frame, 'div', 'stage-media-sprite');
    getStageStickers().then(catalog => {
      if (!sprite.isConnected) return;
      const {file, terrorFile, fps, frames} = catalog.find(s => s.id === packId);
      sprite.style.setProperty('--sm-sheet', `url("${stickerUrl(file)}")`);
      sprite.style.setProperty('--sm-fear', `url("${stickerUrl(terrorFile)}")`);
      sprite.style.setProperty('--sm-frames', frames);
      sprite.style.animationDuration = frames / fps + 's';
    }).catch(() => {
      if (sprite.isConnected) onNotice?.('Não foi possível abrir a figurinha.');
    });
    return {destroy: () => frame.remove()};
  }
  const isVideo = blob.type.startsWith('video/');
  const el = child(frame, isVideo ? 'video' : 'img', 'stage-media-content');
  el.draggable = false;
  if (isVideo) {
    el.muted = el.defaultMuted = true;
    el.loop = el.playsInline = true;
    el.disablePictureInPicture = true;
    el.disableRemotePlayback = true;
  } else {
    el.alt = '';
    el.decoding = 'async';
  }
  let still, paused;
  const url = URL.createObjectURL(blob);
  el.src = url;

  // GIF/WebP não possuem pause(). Tire uma única foto só ao pausar e
  // deixe o decodificador nativo cuidar da animação ao retomar.
  function freeze() {
    if (!paused || still || !el.naturalWidth) return;
    const scale = Math.min(1, 2560 / Math.max(el.naturalWidth, el.naturalHeight));
    still = child(frame, 'canvas', 'stage-media-content');
    still.width = Math.max(1, Math.round(el.naturalWidth * scale));
    still.height = Math.max(1, Math.round(el.naturalHeight * scale));
    const ctx = still.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(el, 0, 0, still.width, still.height);
    el.hidden = true;
  }
  if (!isVideo) el.onload = freeze;
  function pause(value) {
    if (value === paused) return;
    paused = value;
    if (isVideo) {
      if (value) el.pause();
      else el.play().catch(error => {
        if (el.isConnected && error.name !== 'AbortError') onNotice?.('Não foi possível reproduzir este vídeo.');
      });
    } else if (value) freeze();
    else if (still) {
      still.remove();
      still = null;
      el.hidden = false;
    }
  }
  function destroy() {
    el.onload = null;
    if (isVideo) {
      el.muted = true;
      el.pause();
    }
    el.removeAttribute('src');
    if (isVideo) el.load();
    frame.remove();
    URL.revokeObjectURL(url);
  }
  return {video: isVideo ? el : null, pause, destroy};
}

// Cortar as barras de contain e a parte excedente de cover. As coordenadas
// dos itens continuam no espaço da fonte original mesmo após o recorte.
function measure({parent, video, fit, crop}) {
  const box = video.getBoundingClientRect();
  const logical = {videoWidth:video.videoWidth, videoHeight:video.videoHeight, getBoundingClientRect:() => box};
  const rect = stageMediaRect(logical, fit, crop);
  if (!rect) return null;
  const base = parent.getBoundingClientRect();
  const offsetX = Math.max(0, rect.x), offsetY = Math.max(0, rect.y);
  return {
    ...rect, offsetX, offsetY, logical, fit,
    left:box.left - base.left - parent.clientLeft + offsetX,
    top:box.top - base.top - parent.clientTop + offsetY,
    visibleW:Math.min(box.width, rect.width),
    visibleH:Math.min(box.height, rect.height),
  };
}

function position(view, item, rect) {
  const bounds = clampStageMediaBounds(item.xNorm, item.yNorm, item.wNorm, item.aspect, rect);
  const {visibleW, visibleH, offsetX, offsetY} = rect;
  const w = bounds.widthPct * rect.width / 100, h = w / bounds.aspect;
  const x = bounds.centerX - offsetX - w / 2, y = bounds.centerY - offsetY - h / 2;
  const {node, tools, resize, author} = view;
  if (view.x === x && view.y === y && view.w === w && view.h === h &&
      view.visibleW === visibleW && view.visibleH === visibleH) return;
  if (view.w !== w) node.style.width = px(w);
  if (view.h !== h) node.style.height = px(h);
  if (view.x !== x || view.y !== y) node.style.transform = translate(x, y);
  Object.assign(view, {x, y, w, h, visibleW, visibleH});
  if (!tools) return; // prévia sem comandos

  // Os comandos acompanham a parte visível mesmo nos quatro cantos. Sem
  // leituras de layout durante o arraste ou no processamento de media-move.
  const buttonSize = view.guest ? Math.min(38, Math.floor((visibleW - 8) / tools.childElementCount)) : 24;
  const bar = tools.childElementCount * buttonSize + 4;
  const barHeight = view.guest ? 42 : 26;
  if (view.guest && view.buttonSize !== buttonSize) {
    tools.style.setProperty('--sm-control', px(buttonSize));
    view.buttonSize = buttonSize;
  }
  const barX = clamp(x + (w - bar) / 2, 2, visibleW - bar - 2);
  const above = y + h + barHeight + 3 > visibleH && y >= barHeight + 3;
  const barY = above ? clamp(y - barHeight, 2, visibleH - barHeight - 19) : clamp(y + h, 19, visibleH - barHeight - 2);
  const move = (el, left, top) => {
    const next = translate(left - x, top - y);
    if (el.style.transform !== next) el.style.transform = next;
  };
  move(tools, barX, barY);
  const tagX = clamp(x, 1, visibleW - 86);
  let tagY = above ? barY - 18 : y - 18;
  if (tagY < 1) tagY = above ? y + h : barY + barHeight;
  if (tagY + 18 >= visibleH) tagY = above ? y : 1;
  move(author, tagX, tagY);
  if (resize) {
    // Nunca encobrir o ponto de arraste de uma figurinha pequena no quadro.
    const right = Math.min(x + w, visibleW), left = Math.max(x, 0);
    const small = right - left < 42;
    const gripX = small ? (right + 19 <= visibleW ? right : left - 18) : right - 18;
    const gripY = clamp(y + h - 18, 1, visibleH - 19);
    move(resize, gripX, above ? Math.max(barY + 26, gripY) : Math.min(barY - 18, gripY));
  }
}

export function createStageMediaStage({control, getSurface, onSave, onNotice, onPlace, onAiming, onDragging, guest = false}) {
  const cards = new Map(), starts = new Map();
  let layer, rect, surface, observed, observer, placement, drag, frame, pending, destroyed = false;

  function setSound(view, enabled) {
    if (!view.sound) return;
    const allowed = control.policy.allowAudio;
    const audible = allowed && enabled;
    view.media.video.muted = !audible;
    view.sound.disabled = !allowed;
    label(view.sound, !allowed ? 'Som bloqueado pelo anfitrião' : audible
      ? 'Silenciar neste aparelho' : 'Ouvir neste aparelho', audible ? 'volume' : 'volume-mudo', audible);
  }

  function refresh(view, item) {
    const {node, pin, pause, media, ttl} = view;
    const old = view.item;
    view.item = item;
    if (old?.pinned !== item.pinned) {
      node.dataset.pinned = String(item.pinned);
      if (pin) label(pin, item.pinned ? 'Desafixar e mostrar por 10 s' : 'Fixar', 'overlay-pin', item.pinned);
      ttl.hidden = item.pinned;
      view.progress?.cancel();
      view.fade?.cancel();
      if (!item.pinned) {
        const elapsed = performance.now() - starts.get(item.id);
        view.progress = ttl.animate([{transform:'scaleX(1)'}, {transform:'scaleX(0)'}],
          {duration:item.ttlMs, delay:-elapsed, fill:'forwards'});
        view.fade = node.animate([{opacity:1}, {opacity:0}],
          {duration:1200, delay:item.ttlMs - elapsed - 1200, fill:'forwards'});
      }
    }
    if (pin && pin.disabled === control.policy.allowPin) pin.disabled = !control.policy.allowPin;
    const paused = item.paused || view.localPause;
    if (view.paused !== paused || old?.paused !== item.paused) {
      node.dataset.paused = String(paused);
      view.paused = paused;
      media.pause?.(paused);
      if (pause) {
        pause.disabled = !view.edit && item.paused;
        label(pause, pause.disabled ? 'Pausado na sala' : paused ? 'Reproduzir' : 'Pausar',
          paused ? 'play' : 'pausa', paused);
      }
    }
    if (view.sound && view.sound.disabled !== !control.policy.allowAudio) setSound(view, false);
    position(view, item, rect);
  }

  function add(item) {
    const {id, packId, mediaKind, authorPeerId} = item;
    const edit = control.mesh.isVisitingForeignRoom === false || control.mesh.localPeerId === authorPeerId;
    const blob = control.blobs.get(id);
    if (!packId && !blob) return;
    const node = child(layer, 'div', 'stage-media-card');
    node.tabIndex = 0;
    node.setAttribute('role', 'group');
    node.setAttribute('aria-label', 'Mídia de ' + item.author);
    Object.assign(node.dataset, {id, kind:mediaKind, editable:edit});
    const media = mountMedia(node, {packId, blob}, onNotice);
    const author = child(node, 'span', 'stage-media-author', item.author);
    author.dir = 'auto';
    const ttl = child(node, 'span', 'stage-media-ttl');
    const tools = child(node, 'div', 'stage-media-tools');
    const view = {node, media, author, ttl, tools, edit, localPause:false, guest};
    if (edit && guest) {
      button(tools, 'shrink', 'Diminuir', null, '−');
      button(tools, 'grow', 'Aumentar', null, '+');
    }
    if (edit) view.pin = button(tools, 'pin', 'Fixar', 'overlay-pin');
    const animated = packId || mediaKind === 'video' || mediaKind === 'gif' ||
      (control.cache?.get(item.sha256)?.animated ?? item.mime === 'image/webp');
    if (animated) view.pause = button(tools, 'pause', 'Pausar', 'pausa');
    if (media.video && item.hasAudio) {
      view.sound = button(tools, 'sound', 'Ouvir neste aparelho', 'volume-mudo');
      setSound(view, false);
    }
    button(tools, 'save', 'Salvar em Minhas', 'estrela');
    if (edit) {
      button(tools, 'remove', 'Fechar', 'fechar');
      if (!guest) view.resize = button(node, 'resize', 'Redimensionar com o mouse ou as setas', null, '↘');
    }
    cards.set(id, view);
    refresh(view, item);
  }

  function drop(id) {
    const view = cards.get(id);
    if (!view) return;
    if (drag?.view === view) stopDrag();
    view.fade?.cancel();
    view.progress?.cancel();
    view.media.destroy();
    view.node.remove();
    cards.delete(id);
  }

  function click(e) {
    e.stopPropagation();
    const action = e.target.closest('button')?.dataset.action;
    if (!action) return;
    if (action === 'center') return place(center());
    if (action === 'cancel') return cancel();
    const id = e.target.closest('.stage-media-card')?.dataset.id;
    const view = cards.get(id);
    if (!view) return;
    const {item, edit} = view;
    if (action === 'save') onSave?.(item, control.blobs.get(id));
    if (action === 'sound' && view.sound) setSound(view, view.media.video.muted);
    if (action === 'remove' && edit) control.remove(id);
    if (edit && (action === 'shrink' || action === 'grow')) {
      control.move(id, {wNorm:clamp(item.wNorm + (action === 'grow' ? .05 : -.05), .08, .65)});
    }
    if (action === 'pin' && edit) control.move(id, {pinned:!item.pinned});
    if (action === 'pause') {
      if (edit) control.move(id, {paused:!item.paused});
      else {
        view.localPause = !view.localPause;
        refresh(view, item);
      }
    }
  }

  function keyboard(e) {
    const view = cards.get(e.target.closest('.stage-media-card')?.dataset.id);
    if (!view?.edit || e.ctrlKey || e.altKey || e.metaKey) return;
    const dx = Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft');
    const dy = Number(e.key === 'ArrowDown') - Number(e.key === 'ArrowUp');
    if (!dx && !dy) return;
    e.preventDefault();
    e.stopPropagation();
    const {id, xNorm, yNorm, wNorm} = view.item;
    if (e.target === view.resize) control.move(id, {wNorm:clamp(wNorm + (dx + dy) * .02, .08, .65)});
    else control.move(id, point(xNorm + dx * .02 * rect.crop.w, yNorm + dy * .02 * rect.crop.h));
  }

  function point(x, y) {
    const {xNorm, yNorm} = clampStageMediaBounds(x, y, .22, 1, rect);
    return {xNorm, yNorm};
  }
  function center() {
    const c = rect.crop;
    return point(c.x + c.w / 2, c.y + c.h / 2);
  }

  function down(e) {
    e.stopPropagation();
    if (drag || e.isPrimary === false || e.button !== 0) return;
    const btn = e.target.closest('button');
    if (btn && btn.dataset.action !== 'resize') return;
    const view = placement || cards.get(e.target.closest('.stage-media-card')?.dataset.id);
    if (!view) return;
    e.preventDefault();
    view.node.focus({preventScroll:true});
    if (!placement && !view.edit) return;
    const {item} = view;
    drag = {view, id:e.pointerId, x:e.clientX, y:e.clientY, item, resize:Boolean(btn),
      origin:point(item.xNorm, item.yNorm)};
    view.node.setPointerCapture(e.pointerId);
    if (!placement) onDragging?.(true);
    view.node.classList.add('is-dragging');
    if (placement) updatePointer(e);
  }

  function updatePointer({clientX, clientY}) {
    const {logical, fit, crop, width, height} = rect;
    const dx = drag ? clientX - drag.x : 0, dy = drag ? clientY - drag.y : 0;
    if (placement) {
      const pt = mapClientPointToStageMediaNorm(logical, clientX, clientY, fit, crop);
      if (!pt) return;
      const item = placement.item;
      const span = Math.max(Math.abs(dx), Math.abs(dy) * item.aspect);
      const wNorm = span > 5 ? clamp(span * crop.w / width, .08, .65) : placement.initialW;
      const mid = span > 5 ? point(pt.xNorm - dx * crop.w / width / 2, pt.yNorm - dy * crop.h / height / 2) : pt;
      Object.assign(item, mid, {wNorm});
      position(placement.ghost, item, rect);
    } else if (drag) {
      if (!drag.moved && dx === 0 && dy === 0) return;
      drag.moved = true;
      const {item, resize, view, origin} = drag;
      const delta = (dx + dy / item.aspect) / (1 + 1 / item.aspect ** 2);
      const patch = resize ? {wNorm:clamp(item.wNorm + 2 * delta * crop.w / width, .08, .65)}
        : point(origin.xNorm + dx * crop.w / width, origin.yNorm + dy * crop.h / height);
      // O canal já agrega movimentos em lotes de 40 ms. A UI local pode
      // acompanhar o ponteiro sem criar uma segunda fila de pacotes.
      if (Object.keys(patch).some(key => patch[key] !== view.item[key])) control.move(item.id, patch);
    }
  }

  function move(e) {
    if ((!drag && !placement) || (drag && drag.id !== e.pointerId)) return;
    pending = e;
    if (!frame) frame = requestAnimationFrame(() => {
      frame = null;
      updatePointer(pending);
      pending = null;
    });
  }
  function stopDrag() {
    if (frame) cancelAnimationFrame(frame);
    pending = frame = null;
    if (!drag) return;
    const {view, id} = drag;
    drag = null;
    if (!placement) onDragging?.(false);
    view.node.classList.remove('is-dragging');
    if (view.node.hasPointerCapture(id)) view.node.releasePointerCapture(id);
  }
  function up(e) {
    if (!drag || drag.id !== e.pointerId) return;
    e.stopPropagation();
    const commit = e.type === 'pointerup';
    if (commit) updatePointer(e);
    stopDrag();
    if (placement && commit) place(placement.item);
  }

  function mount(parent) {
    layer = child(parent, 'div', 'stage-media-layer');
    layer.addEventListener('pointerdown', down);
    layer.addEventListener('pointermove', move);
    for (const type of ['pointerup','pointercancel','lostpointercapture']) layer.addEventListener(type, up);
    layer.addEventListener('click', click);
    layer.addEventListener('dblclick', e => e.stopPropagation());
    layer.addEventListener('keydown', keyboard);
    parent.ownerDocument.addEventListener('visibilitychange', sync);
    parent.ownerDocument.defaultView.addEventListener('blur', stopDrag);
    observer = new ResizeObserver(sync);
    observer.observe(parent);
  }
  function unmount() {
    if (!layer) return;
    stopDrag();
    observer.disconnect();
    observed?.removeEventListener('resize', sync);
    observed = null;
    layer.ownerDocument.removeEventListener('visibilitychange', sync);
    layer.ownerDocument.defaultView.removeEventListener('blur', stopDrag);
    layer.remove();
    layer = null;
  }

  function sync() {
    if (destroyed) return;
    const next = control.policy.enabled && (control.items.size || placement) ? getSurface() : null;
    if (placement && (next?.parent !== surface?.parent || next?.targetPeerId !== surface?.targetPeerId)) endAim();
    surface = next;
    if (layer && layer.parentNode !== next?.parent) unmount();
    if (next && !layer) mount(next.parent);
    const video = next?.video?.nodeType === 1 ? next.video : null;
    if (video !== observed) {
      if (observed) {
        observed.removeEventListener('resize', sync);
        observer.unobserve(observed);
      }
      observed = video;
      if (video) {
        video.addEventListener('resize', sync);
        observer.observe(video);
      }
    }
    rect = next && !next.parent.ownerDocument.hidden ? measure(next) : null;
    if (!rect && placement) endAim();
    const visible = item => item && rect && (!item.targetPeerId || next.targetPeerId === item.targetPeerId);
    for (const [id, view] of cards) {
      if (!visible(control.items.get(id)) || view.node.parentNode !== layer) drop(id);
    }
    for (const id of starts.keys()) if (!control.items.has(id)) starts.delete(id);
    for (const [id, item] of control.items) {
      if (!starts.has(id)) starts.set(id, item.pinned ? null : performance.now());
      if (!visible(item)) continue;
      if (cards.has(id)) refresh(cards.get(id), item);
      else add(item);
    }
    if (!layer) return;
    const hidden = !rect || (!cards.size && !placement);
    if (layer.hidden !== hidden) layer.hidden = hidden;
    if (!rect) return;
    const box = {left:px(rect.left), top:px(rect.top), width:px(rect.visibleW), height:px(rect.visibleH)};
    for (const [key, value] of Object.entries(box)) {
      if (layer.style[key] !== value) layer.style[key] = value;
    }
    if (placement?.ghost) position(placement.ghost, placement.item, rect);
  }

  function handle(event) {
    if (destroyed) return;
    if (event.type === 'media-remove') {
      starts.delete(event.id);
      drop(event.id);
      if (!control.items.size && !placement) unmount();
      else if (layer && !cards.size && !placement) layer.hidden = true;
    } else if (event.type === 'media-move') {
      const {item} = event;
      const view = cards.get(item.id);
      if (item.pinned && starts.get(item.id) !== null) starts.set(item.id, null);
      if (!item.pinned && starts.get(item.id) == null) starts.set(item.id, performance.now());
      if (view) refresh(view, item);
    } else if (event.type !== 'media-rejected') sync();
  }

  function endAim() {
    stopDrag();
    placement.media?.destroy();
    placement.node?.remove();
    placement = null;
    layer?.classList.remove('is-aiming');
    onAiming?.(false);
  }
  function cancel() {
    if (!placement) return;
    endAim();
    sync();
  }
  function place({xNorm, yNorm, wNorm = placement.initialW}) {
    const {source, ttlMs} = placement;
    cancel();
    onPlace(source, {xNorm, yNorm, wNorm, ttlMs});
  }
  function aim(source, settings = {}) {
    if (destroyed || !control.policy.enabled) return false;
    if (source.sourceKind === 'pack' ? !STICKERS.includes(source.packId)
      : !/^(image\/(png|jpeg|webp|gif)|video\/(mp4|webm))$/.test(source.blob?.type)) return false;
    cancel();
    surface = getSurface();
    if (!surface) return false;
    placement = {source, initialW:clamp(settings.wNorm ?? .22, .08, .65),
      ttlMs:STAGE_TTLS.includes(settings.ttlMs) ? settings.ttlMs : 10000};
    sync();
    if (!placement) return false;
    layer.classList.add('is-aiming');
    const node = placement.node = child(layer, 'div', 'stage-media-aim');
    node.tabIndex = -1;
    const ghost = child(node, 'div', 'stage-media-ghost');
    placement.media = mountMedia(ghost, source, onNotice);
    placement.ghost = {node:ghost};
    placement.item = {...center(), wNorm:placement.initialW, aspect:source.aspect || 1};
    position(placement.ghost, placement.item, rect);
    const banner = child(node, 'div', 'stage-media-banner');
    child(banner, 'span', 'stage-media-instruction', guest ? 'Toque na tela para soltar' : 'Clique para soltar ou arraste para ajustar');
    const home = button(banner, 'center', 'Jogar no centro', null, guest ? 'Centro' : 'Jogar no centro');
    button(banner, 'cancel', 'Cancelar', null, 'Cancelar');
    home.focus({preventScroll:true});
    onAiming?.(true);
    return true;
  }
  function destroy() {
    destroyed = true;
    if (placement) endAim();
    for (const id of cards.keys()) drop(id);
    unmount();
    starts.clear();
    surface = rect = null;
  }
  return {sync, handle, aim, cancel, isAiming:() => !!placement, mediaElement:id=>cards.get(id)?.media.video, destroy};
}
