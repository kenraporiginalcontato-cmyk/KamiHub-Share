// KamiHub v1.8.0 — Modo "Cadeado / Trava-Toque" (Cinema de Bolso)
// Escudo transparente 16-bit que bloqueia toques acidentais durante filmes e transmissões
// mantendo 100% da visibilidade do vídeo. Destrava só por duplo-toque (<=340ms), deslize (>=84px) ou Esc.
// DOM 100% construído via createElement/textContent (sem injeção de markup).

export const POCKET_DOUBLE_TAP_MS = 340;
export const POCKET_SLIDE_UNLOCK_PX = 84;
export const POCKET_DIM_DELAY_MS = 3000;
export const POCKET_HINT_DURATION_MS = 2000;

export const POCKET_HINT_TEXT = 'Toque 2× ou deslize o 🔒 para destravar';

/**
 * Avalia de forma pura se um gesto no cadeado deve destravar o Cinema de Bolso.
 */
export function evaluatePocketUnlockGesture({
  type = 'tap',
  slidePx = 0,
  tapDeltaMs = Infinity,
  key = '',
} = {}) {
  if (type === 'key' && key === 'Escape') {
    return { unlock: true, reason: 'escape' };
  }
  if (type === 'slide' && Number.isFinite(slidePx) && slidePx >= POCKET_SLIDE_UNLOCK_PX) {
    return { unlock: true, reason: 'slide' };
  }
  if (type === 'tap' && Number.isFinite(tapDeltaMs) && tapDeltaMs >= 0 && tapDeltaMs <= POCKET_DOUBLE_TAP_MS) {
    return { unlock: true, reason: 'double-tap' };
  }
  return { unlock: false, reason: 'none' };
}

export function createPocketLock({
  hostEl = null,
  onChange = null,
  notify = null,
} = {}) {
  let locked = false;
  let destroyed = false;
  let dimTimer = null;
  let hintTimer = null;
  let pulseTimer = null;
  let lastPillTapAt = 0;
  let lastShieldTapAt = 0;
  let gesture = null;

  const hasDom = typeof document !== 'undefined';
  const targetHost = hostEl || (hasDom ? document.body : null);
  const useFixed = !hostEl || (hasDom && hostEl === document.body);

  let el = null;
  let pill = null;
  let hintEl = null;
  let abort = null;

  if (hasDom) {
    abort = new AbortController();
    const { signal } = abort;

    el = document.createElement('div');
    el.className = useFixed ? 'kh-pocket-shield is-fixed' : 'kh-pocket-shield';
    el.hidden = true;
    el.setAttribute('role', 'region');
    el.setAttribute('aria-label', 'Tela travada — Cinema de Bolso');

    const corner = document.createElement('div');
    corner.className = 'kh-pocket-corner';

    hintEl = document.createElement('span');
    hintEl.className = 'kh-pocket-hint';
    hintEl.setAttribute('role', 'status');
    hintEl.setAttribute('aria-live', 'polite');
    hintEl.textContent = POCKET_HINT_TEXT;

    pill = document.createElement('div');
    pill.className = 'kh-pocket-pill';
    pill.setAttribute('role', 'button');
    pill.setAttribute('tabindex', '0');
    pill.setAttribute('aria-label', POCKET_HINT_TEXT);
    pill.title = POCKET_HINT_TEXT;

    const track = document.createElement('div');
    track.className = 'kh-pocket-track';

    const fill = document.createElement('div');
    fill.className = 'kh-pocket-fill';

    const arrows = document.createElement('span');
    arrows.className = 'kh-pocket-arrows';
    arrows.setAttribute('aria-hidden', 'true');
    arrows.textContent = '>>>';

    const thumb = document.createElement('span');
    thumb.className = 'kh-pocket-thumb';
    thumb.setAttribute('aria-hidden', 'true');
    thumb.textContent = '🔒';

    track.append(fill, arrows, thumb);
    pill.append(track);
    corner.append(hintEl, pill);
    el.append(corner);

    if (targetHost) {
      targetHost.append(el);
    }

    const resetSlideVisual = () => {
      if (!pill) return;
      pill.classList.remove('is-dragging');
      pill.style.setProperty('--kh-slide-x', '0px');
      pill.style.setProperty('--kh-slide-pct', '0%');
    };

    const clearTimers = () => {
      clearTimeout(dimTimer);
      clearTimeout(hintTimer);
      clearTimeout(pulseTimer);
      dimTimer = hintTimer = pulseTimer = null;
    };

    const scheduleDim = () => {
      clearTimeout(dimTimer);
      dimTimer = setTimeout(() => {
        if (locked && el && !gesture) {
          el.classList.add('is-dimmed');
        }
      }, POCKET_DIM_DELAY_MS);
    };

    const pulseHint = () => {
      if (!locked || !el) return;
      const now = performance.now();
      if (now - lastShieldTapAt < 60) return;
      lastShieldTapAt = now;

      el.classList.remove('is-dimmed');
      el.classList.add('has-hint', 'is-pulsing');

      clearTimeout(pulseTimer);
      pulseTimer = setTimeout(() => {
        el?.classList.remove('is-pulsing');
      }, 740);

      clearTimeout(hintTimer);
      hintTimer = setTimeout(() => {
        el?.classList.remove('has-hint');
      }, POCKET_HINT_DURATION_MS);

      scheduleDim();
    };

    // Absorve qualquer toque/arraste acidental no escudo inteiro.
    const absorbShield = (event) => {
      if (!locked) return;
      if (pill && pill.contains(event.target)) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.type === 'pointerdown' || event.type === 'touchstart') {
        pulseHint();
      }
    };

    for (const evName of [
      'pointerdown', 'pointermove', 'pointerup', 'pointercancel',
      'click', 'dblclick', 'contextmenu', 'wheel',
    ]) {
      el.addEventListener(evName, absorbShield, { signal });
    }
    for (const evName of ['touchstart', 'touchmove', 'touchend', 'touchcancel']) {
      el.addEventListener(evName, absorbShield, { signal, passive: false });
    }

    // Gestos de destravamento exclusivamente na pílula do cadeado (Pointer + Touch).
    const beginPillGesture = (source, id, clientX, clientY) => {
      if (!locked) return false;
      const now = performance.now();
      if (gesture && gesture.source !== source && now - gesture.startedAt < 90) {
        return false;
      }
      gesture = {
        source,
        id,
        startX: clientX,
        startY: clientY,
        dx: 0,
        dragged: false,
        startedAt: now,
      };
      el.classList.remove('is-dimmed');
      pill.classList.add('is-dragging');
      clearTimeout(dimTimer);
      return true;
    };

    const movePillGesture = (source, id, clientX) => {
      if (!locked || !gesture || gesture.source !== source || gesture.id !== id) return;
      const rawDx = clientX - gesture.startX;
      const clampedDx = Math.max(0, Math.min(POCKET_SLIDE_UNLOCK_PX + 12, rawDx));
      gesture.dx = clampedDx;
      if (clampedDx >= 10) gesture.dragged = true;

      const pct = Math.min(100, Math.round((clampedDx / POCKET_SLIDE_UNLOCK_PX) * 100));
      pill.style.setProperty('--kh-slide-x', `${Math.round(clampedDx)}px`);
      pill.style.setProperty('--kh-slide-pct', `${pct}%`);

      if (evaluatePocketUnlockGesture({ type: 'slide', slidePx: clampedDx }).unlock) {
        gesture = null;
        lastPillTapAt = 0;
        resetSlideVisual();
        unlock();
      }
    };

    const endPillGesture = (source, id, cancelled = false) => {
      if (!gesture || gesture.source !== source || gesture.id !== id) return;
      const finished = gesture;
      gesture = null;
      resetSlideVisual();

      if (!locked) return;
      if (!cancelled && !finished.dragged) {
        const now = performance.now();
        const delta = lastPillTapAt > 0 ? now - lastPillTapAt : Infinity;
        if (evaluatePocketUnlockGesture({ type: 'tap', tapDeltaMs: delta }).unlock) {
          lastPillTapAt = 0;
          unlock();
          return;
        }
        lastPillTapAt = now;
        lastShieldTapAt = 0;
        pulseHint();
      } else {
        scheduleDim();
      }
    };

    pill.addEventListener('pointerdown', (e) => {
      if (!locked) return;
      e.preventDefault();
      e.stopPropagation();
      if (beginPillGesture('pointer', e.pointerId, e.clientX, e.clientY)) {
        try { pill.setPointerCapture?.(e.pointerId); } catch {}
      }
    }, { signal });

    pill.addEventListener('pointermove', (e) => {
      if (!locked) return;
      e.preventDefault();
      e.stopPropagation();
      movePillGesture('pointer', e.pointerId, e.clientX);
    }, { signal });

    pill.addEventListener('pointerup', (e) => {
      if (!locked) return;
      e.preventDefault();
      e.stopPropagation();
      endPillGesture('pointer', e.pointerId, false);
    }, { signal });

    pill.addEventListener('pointercancel', (e) => {
      e.preventDefault();
      e.stopPropagation();
      endPillGesture('pointer', e.pointerId, true);
    }, { signal });

    pill.addEventListener('touchstart', (e) => {
      if (!locked) return;
      e.preventDefault();
      e.stopPropagation();
      const t = e.changedTouches?.[0];
      if (t) beginPillGesture('touch', t.identifier, t.clientX, t.clientY);
    }, { signal, passive: false });

    pill.addEventListener('touchmove', (e) => {
      if (!locked) return;
      e.preventDefault();
      e.stopPropagation();
      if (!gesture || gesture.source !== 'touch') return;
      const t = Array.from(e.changedTouches || []).find((item) => item.identifier === gesture.id);
      if (t) movePillGesture('touch', t.identifier, t.clientX);
    }, { signal, passive: false });

    pill.addEventListener('touchend', (e) => {
      if (!locked) return;
      e.preventDefault();
      e.stopPropagation();
      if (!gesture || gesture.source !== 'touch') return;
      const t = Array.from(e.changedTouches || []).find((item) => item.identifier === gesture.id);
      if (t) endPillGesture('touch', t.identifier, false);
    }, { signal, passive: false });

    pill.addEventListener('touchcancel', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!gesture || gesture.source !== 'touch') return;
      const t = Array.from(e.changedTouches || []).find((item) => item.identifier === gesture.id);
      if (t) endPillGesture('touch', t.identifier, true);
    }, { signal, passive: false });

    pill.addEventListener('click', (e) => {
      if (!locked) return;
      e.preventDefault();
      e.stopPropagation();
    }, { signal });

    pill.addEventListener('contextmenu', (e) => {
      if (!locked) return;
      e.preventDefault();
      e.stopPropagation();
    }, { signal });

    window.addEventListener('keydown', (e) => {
      if (!locked) return;
      if (evaluatePocketUnlockGesture({ type: 'key', key: e.key }).unlock) {
        e.preventDefault();
        e.stopPropagation();
        unlock();
      }
    }, { signal, capture: true });

    el._khClearTimers = clearTimers;
    el._khScheduleDim = scheduleDim;
    el._khResetSlide = resetSlideVisual;
  }

  function lock({ silent = false } = {}) {
    if (destroyed || locked) return locked;
    locked = true;
    lastPillTapAt = 0;
    gesture = null;
    if (el) {
      el._khResetSlide?.();
      el.hidden = false;
      el.classList.remove('is-dimmed', 'is-pulsing');
      el.classList.add('has-hint');
      clearTimeout(hintTimer);
      hintTimer = setTimeout(() => {
        el?.classList.remove('has-hint');
      }, POCKET_HINT_DURATION_MS);
      el._khScheduleDim?.();
    }
    targetHost?.classList?.add('is-pocket-locked');
    onChange?.(true);
    if (!silent) {
      notify?.('🔒 Cinema de Bolso ativado — toque 2× ou deslize o cadeado para destravar.');
    }
    return true;
  }

  function unlock({ silent = false } = {}) {
    if (!locked) return false;
    locked = false;
    lastPillTapAt = 0;
    gesture = null;
    if (el) {
      el._khClearTimers?.();
      el._khResetSlide?.();
      el.hidden = true;
      el.classList.remove('is-dimmed', 'has-hint', 'is-pulsing');
    }
    targetHost?.classList?.remove('is-pocket-locked');
    onChange?.(false);
    if (!silent) {
      notify?.('🔓 Tela destravada!');
    }
    return false;
  }

  function toggle() {
    return locked ? unlock() : lock();
  }

  function isLocked() {
    return locked;
  }

  function destroy() {
    if (destroyed) return;
    unlock({ silent: true });
    destroyed = true;
    clearTimeout(dimTimer);
    clearTimeout(hintTimer);
    clearTimeout(pulseTimer);
    abort?.abort();
    el?.remove();
  }

  return {
    lock,
    unlock,
    toggle,
    isLocked,
    destroy,
    el,
  };
}
