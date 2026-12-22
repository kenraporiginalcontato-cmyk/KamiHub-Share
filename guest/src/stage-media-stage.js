// A camada só conhece o vídeo de fundo pela geometria. Bytes, prazos e
// autorização de cada ação pertencem ao StageMediaControl da sala.
import {
  clampStageMediaBounds, mapClientPointToStageMediaNorm, normalizeStageRotation,
  rotatedStageMediaBox, stageMediaRect, STAGE_TTLS, STICKERS,
} from './stage-media-overlay.js?v=190';
import { getStageStickers } from './stage-media-tray.js?v=190';
import { drawDigitalBoardMarqueeFrame, getBoardSpec } from './stage-digital-board.js?v=190';
import { STAGE_FRAMES, STAGE_FRAME_META, nextStageFrame, normalizeStageFrame } from './stage-media-frames.js?v=190';
import { computeTimerState, drawStageTimerFrame, resetTimerWidget, toggleTimerWidget } from './stage-timer.js?v=190';
import { computeRngState, drawStageRngFrame, respinRngWidget } from './stage-dice-wheel.js?v=190';
import {
  STAGE_PHYSICS_META, createPhysicsState, drawCornerConfetti, evaluateStagePhysics,
  nextStagePhysicsMode, normalizeStagePhysics,
} from './stage-media-physics.js?v=190';

const clamp = (v, low, high) => Math.max(low, Math.min(v, high));
const stickerUrl = file => new URL(`../assets/stickers/${file}`, import.meta.url).href;
const px = v => Math.round(v * 100) / 100 + 'px';
const translate = (x, y) => `translate3d(${px(x)}, ${px(y)}, 0px)`;
function snapRotation(deg, free = false) {
  const norm = normalizeStageRotation(deg);
  if (free) return norm;
  for (const snap of [0, 90, 180, 270]) {
    const diff = Math.min(Math.abs(norm - snap), 360 - Math.abs(norm - snap));
    if (diff <= 5) return snap;
  }
  return norm;
}
function stepRotation(current, dir = 1) {
  const norm = normalizeStageRotation(current);
  if (norm % 90 === 0) return normalizeStageRotation(norm + dir * 90);
  return normalizeStageRotation(dir > 0 ? Math.ceil(norm / 90) * 90 : Math.floor(norm / 90) * 90);
}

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

function applyCardFrame(node, frameEl, rawFrame, author) {
  const clean = normalizeStageFrame(rawFrame);
  for (const name of STAGE_FRAMES) node.classList.toggle('kh-frame-' + name, name === clean);
  node.dataset.frame = clean;
  if (frameEl) frameEl.dataset.frameCaption = author || 'KamiHub';
  return clean;
}

// Somente IDs do catálogo local ou blobs já inspecionados pelo codec.
// A troca de tema escolhe a folha no CSS, inclusive com a animação em pausa.
function mountMedia(parent, {packId, blob, widget}, onNotice) {
  const frame = child(parent, 'div', 'stage-media-frame');
  frame.setAttribute('aria-hidden', 'true');
  if (widget && (widget.kind === 'marquee' || widget.kind === 'timer' || widget.kind === 'rng')) {
    const canvas = child(frame, 'canvas', 'stage-media-content stage-media-widget-canvas');
    if (widget.kind === 'marquee') {
      canvas.width = 720;
      canvas.height = 180;
    } else if (widget.kind === 'timer') {
      canvas.width = 384;
      canvas.height = 192;
    } else {
      canvas.width = 320;
      canvas.height = 320;
    }
    const ctx = canvas.getContext('2d');
    function drawWidget(w, nowMs) {
      if (!ctx || !w) return;
      if (w.kind === 'marquee') drawDigitalBoardMarqueeFrame(ctx, canvas.width, canvas.height, w, nowMs);
      else if (w.kind === 'timer') drawStageTimerFrame(ctx, canvas.width, canvas.height, w, nowMs);
      else if (w.kind === 'rng') drawStageRngFrame(ctx, canvas.width, canvas.height, w, nowMs);
    }
    drawWidget(widget, Date.now());
    return {frame, widgetCanvas: canvas, drawWidget, destroy: () => frame.remove()};
  }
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
    return {frame, destroy: () => frame.remove()};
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
  return {frame, video: isVideo ? el : null, pause, destroy};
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
  const rot = normalizeStageRotation(item.rot ?? 0);
  const flipX = Boolean(item.flipX);
  const baseW = bounds.widthPct * rect.width / 100, baseH = baseW / bounds.aspect;
  const {boxW: w, boxH: h, frameW, frameH} = rotatedStageMediaBox(baseW, baseH, rot, visibleW, visibleH);
  const x = bounds.centerX - offsetX - w / 2, y = bounds.centerY - offsetY - h / 2;
  const {node, tools, resize, rotate, angle, author, media} = view;
  if (view.x === x && view.y === y && view.w === w && view.h === h &&
      view.rot === rot && view.flipX === flipX &&
      view.visibleW === visibleW && view.visibleH === visibleH) return;
  if (view.w !== w) node.style.width = px(w);
  if (view.h !== h) node.style.height = px(h);
  if (view.x !== x || view.y !== y) node.style.transform = translate(x, y);
  const frameEl = media?.frame;
  if (frameEl) {
    frameEl.style.width = px(frameW);
    frameEl.style.height = px(frameH);
    const fx = flipX ? ' scaleX(-1)' : '';
    const rotCss = rot ? ` rotate(${rot}deg)` : '';
    frameEl.style.transform = `translate(-50%, -50%)${rotCss}${fx}`;
  }
  Object.assign(view, {x, y, w, h, rot, flipX, visibleW, visibleH});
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
  if (angle) {
    const angleX = tagX + 86 <= visibleW - 60 ? tagX + 86 : Math.max(1, tagX - 58);
    move(angle, angleX, tagY);
  }
  if (resize) {
    // Nunca encobrir o ponto de arraste de uma figurinha pequena no quadro.
    const right = Math.min(x + w, visibleW), left = Math.max(x, 0);
    const small = right - left < 42;
    const gripX = small ? (right + 19 <= visibleW ? right : left - 18) : right - 18;
    const gripY = clamp(y + h - 18, 1, visibleH - 19);
    move(resize, gripX, above ? Math.max(barY + 26, gripY) : Math.min(barY - 18, gripY));
  }
  if (rotate) {
    const knob = view.guest ? 28 : 20;
    const knobX = clamp(x + w - knob, 1, visibleW - knob - 1);
    const preferredY = above ? Math.max(y + 1, barY + barHeight + 2) : clamp(y - knob - 2, 1, visibleH - knob - 1);
    move(rotate, knobX, clamp(preferredY, 1, visibleH - knob - 1));
  }
}

export function createStageMediaStage({control, getSurface, onSave, onEditBoard, onNotice, onPlace, onAiming, onDragging, guest = false}) {
  const cards = new Map(), starts = new Map(), touches = new Map();
  let layer, confettiCanvas, confettiCtx, rect, surface, observed, observer, placement, drag, pinch, frame, pending, animRaf = null, destroyed = false;
  const confettiBursts = [];

  function cardNeedsLiveTick(view, nowMs) {
    const item = view.item;
    if (!item) return false;
    if (normalizeStagePhysics(item.physics)) return true;
    const w = item.widget;
    if (!w) return false;
    if (w.kind === 'marquee') return !view.paused;
    if (w.kind === 'timer') {
      const st = computeTimerState(w, nowMs);
      if (st.running && !st.finished) return true;
      if (st.finished && w.mode === 'countdown') {
        const doneAt = (w.startedAt || 0) + Math.max(0, (w.durationMs || 0) - (w.elapsedMs || 0));
        return nowMs - doneAt < 6500;
      }
      return false;
    }
    if (w.kind === 'rng') {
      return computeRngState(w, nowMs).spinning;
    }
    return false;
  }

  function needsLiveLoop(nowMs = Date.now()) {
    if (destroyed || !rect || !layer || layer.hidden) return false;
    if (confettiBursts.length > 0) return true;
    for (const view of cards.values()) {
      if (cardNeedsLiveTick(view, nowMs)) return true;
    }
    return false;
  }

  function stopLiveLoop() {
    if (animRaf) {
      cancelAnimationFrame(animRaf);
      animRaf = null;
    }
  }

  function drawConfettiLayer(nowMs) {
    if (!confettiBursts.length || !rect || !layer) {
      if (confettiCanvas) confettiCanvas.hidden = true;
      return;
    }
    if (!confettiCanvas) {
      confettiCanvas = child(layer, 'canvas', 'stage-media-confetti-layer');
      confettiCtx = confettiCanvas.getContext('2d');
    }
    const cw = Math.max(1, Math.round(rect.visibleW));
    const ch = Math.max(1, Math.round(rect.visibleH));
    if (confettiCanvas.width !== cw) confettiCanvas.width = cw;
    if (confettiCanvas.height !== ch) confettiCanvas.height = ch;
    confettiCanvas.hidden = false;
    if (!confettiCtx) return;
    confettiCtx.clearRect(0, 0, cw, ch);
    for (let i = confettiBursts.length - 1; i >= 0; i -= 1) {
      const b = confettiBursts[i];
      const elapsed = nowMs - b.startMs;
      if (elapsed > 1400) {
        confettiBursts.splice(i, 1);
      } else {
        drawCornerConfetti(confettiCtx, cw, ch, elapsed, b.seed, b.x, b.y);
      }
    }
    if (!confettiBursts.length) confettiCanvas.hidden = true;
  }

  function tickLive() {
    animRaf = null;
    if (destroyed || !rect || !layer || layer.hidden) return;
    const nowMs = Date.now();
    const stageAspect = rect.width / Math.max(1, rect.height);
    for (const view of cards.values()) {
      const item = view.item;
      if (view.media.drawWidget && item.widget) {
        if (item.widget.kind !== 'marquee' || !view.paused) {
          view.media.drawWidget(item.widget, nowMs);
        }
      }
      const phys = normalizeStagePhysics(item.physics);
      if (phys && drag?.view !== view) {
        const ev = evaluateStagePhysics(item, phys, stageAspect, nowMs);
        position(view, {...item, xNorm: ev.xNorm, yNorm: ev.yNorm}, rect);
        if (ev.cornerHit && ev.cornerAtMs && view.lastCornerAt !== ev.cornerAtMs) {
          view.lastCornerAt = ev.cornerAtMs;
          confettiBursts.push({
            x: (view.x ?? 0) + (view.w ?? 0) / 2,
            y: (view.y ?? 0) + (view.h ?? 0) / 2,
            startMs: nowMs,
            seed: (phys.seed + ev.bounceCount) | 0,
          });
        }
      }
    }
    drawConfettiLayer(nowMs);
    if (needsLiveLoop(nowMs)) animRaf = requestAnimationFrame(tickLive);
  }

  function ensureLiveLoop() {
    if (animRaf) return;
    if (needsLiveLoop(Date.now())) animRaf = requestAnimationFrame(tickLive);
  }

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
    const rot = normalizeStageRotation(item.rot ?? 0);
    const flipX = Boolean(item.flipX);
    node.dataset.rot = String(rot);
    node.dataset.flip = String(flipX);
    if (view.flipBtn) label(view.flipBtn, flipX ? 'Desfazer espelhamento (F)' : 'Espelhar horizontal (F)', null, flipX);
    if (view.angle) {
      const showAngle = rot !== 0 || flipX || (drag?.mode === 'rotate' && drag.view === view) || (pinch?.view === view);
      view.angle.hidden = !showAngle;
      if (showAngle) view.angle.textContent = `${rot}°${flipX ? ' ⇄' : ''}`;
    }
    const itemFrame = applyCardFrame(node, media.frame, item.frame, item.author);
    if (view.frameBtn) {
      const meta = STAGE_FRAME_META[itemFrame] || STAGE_FRAME_META.none;
      label(view.frameBtn, `Moldura 16-bit: ${meta.label} (clique para alternar)`, null, itemFrame !== 'none');
    }
    const phys = normalizeStagePhysics(item.physics);
    node.classList.toggle('is-physics', Boolean(phys));
    if (view.physicsBtn) {
      const meta = STAGE_PHYSICS_META[phys ? phys.mode : 'none'] || STAGE_PHYSICS_META.none;
      view.physicsBtn.textContent = phys?.mode === 'gravity' ? '⬇' : '💿';
      label(view.physicsBtn, `Física: ${meta.label} (clique: Parado → Logo DVD → Gravidade)`, null, Boolean(phys));
    }
    if (view.timerToggleBtn && item.widget?.kind === 'timer') {
      const running = Boolean(item.widget.running);
      view.timerToggleBtn.textContent = running ? '⏸' : '▶';
      label(view.timerToggleBtn, running ? 'Pausar cronômetro' : 'Iniciar / Continuar cronômetro', null, running);
    }
    if (media.drawWidget && item.widget) {
      media.drawWidget(item.widget, Date.now());
    }
    if (phys && rect && drag?.view !== view) {
      const stageAspect = rect.width / Math.max(1, rect.height);
      const ev = evaluateStagePhysics(item, phys, stageAspect, Date.now());
      position(view, {...item, xNorm: ev.xNorm, yNorm: ev.yNorm}, rect);
    } else {
      position(view, item, rect);
    }
    ensureLiveLoop();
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
    const media = mountMedia(node, {packId, blob, widget: item.widget}, onNotice);
    const author = child(node, 'span', 'stage-media-author', item.author);
    author.dir = 'auto';
    const ttl = child(node, 'span', 'stage-media-ttl');
    const tools = child(node, 'div', 'stage-media-tools');
    const view = {node, media, author, ttl, tools, edit, localPause:false, guest};
    if (edit) {
      view.angle = button(node, 'reset-rot', 'Resetar rotação e espelho (0)', null, '0°');
      view.angle.className = 'stage-media-button stage-media-angle';
      view.angle.hidden = true;
    }
    if (edit && guest) {
      button(tools, 'shrink', 'Diminuir', null, '−');
      button(tools, 'grow', 'Aumentar', null, '+');
    }
    if (edit) {
      if (item.widget?.kind === 'timer') {
        view.timerToggleBtn = button(tools, 'timer-toggle', 'Pausar / Continuar cronômetro', null, '⏸');
        view.timerResetBtn = button(tools, 'timer-reset', 'Reiniciar cronômetro', null, '↺');
      } else if (item.widget?.kind === 'rng') {
        view.rngSpinBtn = button(tools, 'rng-spin', 'Girar de novo', null, '🎲');
      }
      if (getBoardSpec(id) || (item.sha256 && getBoardSpec(item.sha256))) {
        view.editBoardBtn = button(tools, 'edit-board', 'Editar texto do painel digital', null, '✎');
      }
      view.frameBtn = button(tools, 'frame', 'Trocar moldura 16-bit', null, '🖼');
      view.physicsBtn = button(tools, 'physics', 'Física: Parado → Logo DVD → Gravidade', null, '💿');
      view.rotBtn = button(tools, 'rotate-cw', 'Girar 90° (R · Shift+clique: -90°)', null, '↻');
      view.flipBtn = button(tools, 'flip', 'Espelhar horizontal (F)', null, '⇄');
      view.pin = button(tools, 'pin', 'Fixar', 'overlay-pin');
    }
    const animated = packId || mediaKind === 'video' || mediaKind === 'gif' ||
      item.widget?.kind === 'marquee' ||
      (control.cache?.get(item.sha256)?.animated ?? item.mime === 'image/webp');
    if (animated) view.pause = button(tools, 'pause', 'Pausar', 'pausa');
    if (media.video && item.hasAudio) {
      view.sound = button(tools, 'sound', 'Ouvir neste aparelho', 'volume-mudo');
      setSound(view, false);
    }
    button(tools, 'save', 'Salvar em Minhas', 'estrela');
    if (edit) {
      button(tools, 'remove', 'Fechar', 'fechar');
      view.rotate = button(node, 'rotate', 'Arraste para girar livremente (0°–359° · Shift sem imã)', null, '⟳');
      if (!guest) view.resize = button(node, 'resize', 'Redimensionar com o mouse ou as setas', null, '↘');
    }
    cards.set(id, view);
    refresh(view, item);
  }

  function drop(id) {
    const view = cards.get(id);
    if (!view) return;
    if (drag?.view === view) stopDrag();
    if (pinch?.view === view) stopPinch();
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
    if (action === 'aim-rot' && placement) {
      placement.item.rot = stepRotation(placement.item.rot ?? 0, e.shiftKey ? -1 : 1);
      return position(placement.ghost, placement.item, rect);
    }
    if (action === 'aim-flip' && placement) {
      placement.item.flipX = !placement.item.flipX;
      return position(placement.ghost, placement.item, rect);
    }
    const id = e.target.closest('.stage-media-card')?.dataset.id;
    const view = cards.get(id);
    if (!view) return;
    const {item, edit} = view;
    if (action === 'save') onSave?.(item, control.blobs.get(id));
    if (action === 'edit-board' && edit) onEditBoard?.(item);
    if (action === 'sound' && view.sound) setSound(view, view.media.video.muted);
    if (action === 'remove' && edit) control.remove(id);
    if (edit && (action === 'shrink' || action === 'grow')) {
      control.move(id, {wNorm:clamp(item.wNorm + (action === 'grow' ? .05 : -.05), .08, .65)});
    }
    if (edit && action === 'rotate-cw') {
      control.move(id, {rot:stepRotation(item.rot ?? 0, e.shiftKey ? -1 : 1)});
    }
    if (edit && action === 'flip') {
      control.move(id, {flipX:!item.flipX});
    }
    if (edit && action === 'reset-rot') {
      control.move(id, {rot:0, flipX:false});
    }
    if (edit && action === 'frame') {
      control.move(id, {frame: nextStageFrame(item.frame)});
    }
    if (edit && action === 'physics') {
      const nextMode = nextStagePhysicsMode(item.physics);
      const stageAspect = rect ? rect.width / Math.max(1, rect.height) : 16 / 9;
      const curPhys = normalizeStagePhysics(item.physics);
      const curPos = curPhys
        ? evaluateStagePhysics(item, curPhys, stageAspect, Date.now())
        : {xNorm: item.xNorm, yNorm: item.yNorm};
      if (nextMode === 'none') {
        control.move(id, {xNorm: curPos.xNorm, yNorm: curPos.yNorm, physics: null});
      } else {
        const nextPhys = createPhysicsState(nextMode, curPos.xNorm, curPos.yNorm, Date.now());
        control.move(id, {xNorm: curPos.xNorm, yNorm: curPos.yNorm, physics: nextPhys});
      }
    }
    if (edit && action === 'timer-toggle' && item.widget?.kind === 'timer') {
      control.move(id, {widget: toggleTimerWidget(item.widget, Date.now())});
    }
    if (edit && action === 'timer-reset' && item.widget?.kind === 'timer') {
      control.move(id, {widget: resetTimerWidget(item.widget, Date.now())});
    }
    if (edit && action === 'rng-spin' && item.widget?.kind === 'rng') {
      control.move(id, {widget: respinRngWidget(item.widget, Date.now())});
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
    if (placement && !e.ctrlKey && !e.altKey && !e.metaKey) {
      if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        e.stopPropagation();
        placement.item.rot = stepRotation(placement.item.rot ?? 0, e.shiftKey ? -1 : 1);
        return position(placement.ghost, placement.item, rect);
      }
      if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        e.stopPropagation();
        placement.item.flipX = !placement.item.flipX;
        return position(placement.ghost, placement.item, rect);
      }
      return;
    }
    const view = cards.get(e.target.closest('.stage-media-card')?.dataset.id);
    if (!view?.edit || e.ctrlKey || e.altKey || e.metaKey) return;
    const {id, xNorm, yNorm, wNorm} = view.item;
    if (e.key === 'r' || e.key === 'R') {
      e.preventDefault();
      e.stopPropagation();
      return control.move(id, {rot:stepRotation(view.item.rot ?? 0, e.shiftKey ? -1 : 1)});
    }
    if (e.key === 'f' || e.key === 'F') {
      e.preventDefault();
      e.stopPropagation();
      return control.move(id, {flipX:!view.item.flipX});
    }
    if (e.key === '0') {
      e.preventDefault();
      e.stopPropagation();
      return control.move(id, {rot:0, flipX:false});
    }
    const dx = Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft');
    const dy = Number(e.key === 'ArrowDown') - Number(e.key === 'ArrowUp');
    if (!dx && !dy) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.target === view.resize) control.move(id, {wNorm:clamp(wNorm + (dx + dy) * .02, .08, .65)});
    else if (e.target === view.rotate) control.move(id, {rot:normalizeStageRotation((view.item.rot ?? 0) + (dx + dy) * 15)});
    else control.move(id, point(xNorm + dx * .02 * rect.crop.w, yNorm + dy * .02 * rect.crop.h));
  }

  function wheel(e) {
    if (!e.altKey) return;
    const view = cards.get(e.target.closest('.stage-media-card')?.dataset.id);
    if (!view?.edit) return;
    e.preventDefault();
    e.stopPropagation();
    const step = e.deltaY > 0 ? 15 : -15;
    control.move(view.item.id, {rot:normalizeStageRotation((view.item.rot ?? 0) + step)});
  }

  function cardCenterClient(view) {
    const lb = layer.getBoundingClientRect();
    return {cx:lb.left + view.x + view.w / 2, cy:lb.top + view.y + view.h / 2};
  }

  function stopPinch() {
    if (!pinch) return;
    const {view} = pinch;
    pinch = null;
    touches.clear();
    view.node.classList.remove('is-dragging', 'is-rotating');
    onDragging?.(false);
    refresh(view, view.item);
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
    const btn = e.target.closest('button');
    const action = btn?.dataset.action;
    if (btn && action !== 'resize' && action !== 'rotate') return;
    const view = placement || cards.get(e.target.closest('.stage-media-card')?.dataset.id);
    if (!view) return;
    if (!placement && view.edit && e.pointerType === 'touch' && !btn) {
      touches.set(e.pointerId, {x:e.clientX, y:e.clientY, id:view.item.id});
      const pair = [...touches.entries()].filter(([,p]) => p.id === view.item.id);
      if (pair.length === 2) {
        e.preventDefault();
        stopDrag();
        const [[id1, p1], [id2, p2]] = pair;
        const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
        if (dist >= 12) {
          pinch = {
            view, id1, id2,
            startDist:dist,
            startAngle:Math.atan2(p2.y - p1.y, p2.x - p1.x) * 180 / Math.PI,
            baseW:view.item.wNorm,
            baseRot:view.item.rot ?? 0,
          };
          view.node.classList.add('is-dragging', 'is-rotating');
          onDragging?.(true);
          refresh(view, view.item);
        }
        return;
      }
    }
    if (drag || pinch || e.isPrimary === false || e.button !== 0) return;
    e.preventDefault();
    view.node.focus({preventScroll:true});
    if (!placement && !view.edit) return;
    const {item} = view;
    const mode = action === 'rotate' ? 'rotate' : action === 'resize' ? 'resize' : 'move';
    const activePhys = !placement ? normalizeStagePhysics(item.physics) : null;
    const startPos = activePhys && rect
      ? evaluateStagePhysics(item, activePhys, rect.width / Math.max(1, rect.height), Date.now())
      : item;
    drag = {
      view, id:e.pointerId, x:e.clientX, y:e.clientY, item, mode,
      resize:mode === 'resize',
      origin:point(startPos.xNorm, startPos.yNorm),
    };
    if (mode === 'rotate') {
      const {cx, cy} = cardCenterClient(view);
      drag.cx = cx;
      drag.cy = cy;
      drag.startAngle = Math.atan2(e.clientY - cy, e.clientX - cx) * 180 / Math.PI;
      drag.baseRot = item.rot ?? 0;
      view.node.classList.add('is-rotating');
    }
    view.node.setPointerCapture(e.pointerId);
    if (!placement) onDragging?.(true);
    view.node.classList.add('is-dragging');
    if (mode === 'rotate') refresh(view, item);
    if (placement) updatePointer(e);
  }

  function updatePointer(e) {
    const {clientX, clientY} = e;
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
    } else if (drag?.mode === 'rotate') {
      const curAngle = Math.atan2(clientY - drag.cy, clientX - drag.cx) * 180 / Math.PI;
      const nextRot = snapRotation(drag.baseRot + (curAngle - drag.startAngle), Boolean(e.shiftKey));
      if (nextRot !== drag.view.item.rot) control.move(drag.item.id, {rot:nextRot});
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
    if (pinch && touches.has(e.pointerId)) {
      const prev = touches.get(e.pointerId);
      touches.set(e.pointerId, {x:e.clientX, y:e.clientY, id:prev.id});
      const p1 = touches.get(pinch.id1), p2 = touches.get(pinch.id2);
      if (p1 && p2) {
        e.preventDefault();
        const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
        const curAngle = Math.atan2(p2.y - p1.y, p2.x - p1.x) * 180 / Math.PI;
        const wNorm = clamp(pinch.baseW * (dist / pinch.startDist), .08, .65);
        const rot = snapRotation(pinch.baseRot + (curAngle - pinch.startAngle), false);
        const cur = pinch.view.item;
        if (Math.abs(wNorm - cur.wNorm) > .002 || rot !== cur.rot) {
          control.move(cur.id, {wNorm, rot});
        }
      }
      return;
    }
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
    const {view, id, mode} = drag;
    drag = null;
    if (!placement) onDragging?.(false);
    view.node.classList.remove('is-dragging', 'is-rotating');
    if (view.node.hasPointerCapture(id)) view.node.releasePointerCapture(id);
    if (mode === 'rotate' && view.item) refresh(view, view.item);
  }
  function up(e) {
    if (touches.has(e.pointerId)) {
      touches.delete(e.pointerId);
      if (pinch && (e.pointerId === pinch.id1 || e.pointerId === pinch.id2)) {
        stopPinch();
        return;
      }
    }
    if (!drag || drag.id !== e.pointerId) return;
    e.stopPropagation();
    const commit = e.type === 'pointerup';
    const wasMoved = Boolean(drag.moved);
    const draggedView = drag.view;
    if (commit) updatePointer(e);
    stopDrag();
    if (placement && commit) place(placement.item);
    else if (!placement && commit && wasMoved && draggedView?.item) {
      const phys = normalizeStagePhysics(draggedView.item.physics);
      if (phys) {
        const nextPhys = createPhysicsState(phys.mode, draggedView.item.xNorm, draggedView.item.yNorm, Date.now(), phys.seed);
        control.move(draggedView.item.id, {xNorm: draggedView.item.xNorm, yNorm: draggedView.item.yNorm, physics: nextPhys});
      }
    }
  }

  function mount(parent) {
    layer = child(parent, 'div', 'stage-media-layer');
    layer.addEventListener('pointerdown', down);
    layer.addEventListener('pointermove', move);
    for (const type of ['pointerup','pointercancel','lostpointercapture']) layer.addEventListener(type, up);
    layer.addEventListener('click', click);
    layer.addEventListener('dblclick', e => e.stopPropagation());
    layer.addEventListener('keydown', keyboard);
    layer.addEventListener('wheel', wheel, {passive:false});
    parent.ownerDocument.addEventListener('visibilitychange', sync);
    parent.ownerDocument.defaultView.addEventListener('blur', stopAllDrag);
    observer = new ResizeObserver(sync);
    observer.observe(parent);
  }
  function stopAllDrag() {
    stopDrag();
    stopPinch();
  }
  function unmount() {
    if (!layer) return;
    stopLiveLoop();
    confettiBursts.length = 0;
    confettiCanvas = confettiCtx = null;
    stopAllDrag();
    observer.disconnect();
    observed?.removeEventListener('resize', sync);
    observed = null;
    layer.ownerDocument.removeEventListener('visibilitychange', sync);
    layer.ownerDocument.defaultView.removeEventListener('blur', stopAllDrag);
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
    ensureLiveLoop();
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
  function place({xNorm, yNorm, wNorm = placement.initialW, rot = placement.item?.rot ?? 0, flipX = Boolean(placement.item?.flipX), frame = placement.item?.frame}) {
    const {source, ttlMs} = placement;
    cancel();
    onPlace(source, {
      xNorm, yNorm, wNorm, ttlMs,
      rot: normalizeStageRotation(rot),
      flipX: Boolean(flipX),
      frame: normalizeStageFrame(frame ?? source.frame),
    });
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
    placement.ghost = {node:ghost, media:placement.media};
    const aimFrame = normalizeStageFrame(settings.frame ?? source.frame);
    applyCardFrame(ghost, placement.media.frame, aimFrame, 'Prévia');
    placement.item = {
      ...center(), wNorm:placement.initialW, aspect:source.aspect || 1,
      rot:normalizeStageRotation(settings.rot ?? source.rot ?? 0),
      flipX:Boolean(settings.flipX ?? source.flipX),
      frame:aimFrame,
    };
    position(placement.ghost, placement.item, rect);
    const banner = child(node, 'div', 'stage-media-banner');
    child(banner, 'span', 'stage-media-instruction', guest ? 'Toque na tela para soltar' : 'Clique para soltar ou arraste para ajustar');
    button(banner, 'aim-rot', 'Girar 90° antes de soltar (R)', null, '↻ 90°');
    button(banner, 'aim-flip', 'Espelhar antes de soltar (F)', null, '⇄');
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
