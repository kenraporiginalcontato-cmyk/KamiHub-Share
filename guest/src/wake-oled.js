// Feature #23 — Wake-Lock Inteligente & Economia OLED (KamiHub v1.6.0)
// Mantém a tela acesa durante transmissão via Screen Wake Lock API e escurece bordas/selos
// estáticos após inatividade em modo passivo (cutscenes/filmes) com despertar instantâneo em 0 ms.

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

export function createWakeOledGuard({
  stage = null,
  isStreaming = () => false,
  isHandsOff = () => true,
  idleMs = 90000,
  storageKey = 'kh.wakeOled.v1',
  notify = null,
} = {}) {
  const saved = readStorage(storageKey);
  const timeoutMs = Number.isFinite(idleMs) && idleMs >= 1000 ? idleMs : 90000;
  let oledEco = typeof saved?.oledEco === 'boolean' ? saved.oledEco : true;
  let dimmed = false;
  let lastActivityAt = Date.now();
  let idleTimer = null;
  let pollTimer = null;
  let wakeSentinel = null;
  let lockPending = false;
  let destroyed = false;

  const rowUpdaters = new Set();

  function isWakeLockSupported() {
    return typeof navigator !== 'undefined' && typeof navigator.wakeLock?.request === 'function';
  }

  function isWakeLockActive() {
    return Boolean(wakeSentinel && !wakeSentinel.released);
  }

  function persist() {
    writeStorage(storageKey, { oledEco });
  }

  function syncRows() {
    for (const fn of [...rowUpdaters]) {
      fn();
    }
  }

  function setDimmed(next) {
    const want = Boolean(next);
    if (stage && stage.dataset) {
      if (want) {
        if (stage.dataset.oledDim !== 'true') {
          stage.dataset.oledDim = 'true';
        }
      } else if ('oledDim' in stage.dataset) {
        delete stage.dataset.oledDim;
      }
    }
    if (dimmed !== want) {
      dimmed = want;
      syncRows();
    }
  }

  function clearIdleTimer() {
    if (idleTimer !== null) {
      clearTimeout(idleTimer);
      idleTimer = null;
    }
  }

  function scheduleIdleCheck() {
    clearIdleTimer();
    if (destroyed || !oledEco) return;
    if (!isStreaming() || !isHandsOff()) return;
    const elapsed = Date.now() - lastActivityAt;
    const remaining = Math.max(0, timeoutMs - elapsed);
    if (remaining === 0) {
      setDimmed(true);
      return;
    }
    idleTimer = setTimeout(() => {
      idleTimer = null;
      if (destroyed || !oledEco) return;
      if (!isStreaming() || !isHandsOff()) {
        setDimmed(false);
        return;
      }
      if (Date.now() - lastActivityAt >= timeoutMs - 50) {
        setDimmed(true);
      } else {
        scheduleIdleCheck();
      }
    }, remaining);
  }

  async function acquireWakeLock() {
    if (destroyed || lockPending || isWakeLockActive() || !isWakeLockSupported()) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    if (!isStreaming()) return;

    lockPending = true;
    try {
      const sentinel = await navigator.wakeLock.request('screen');
      if (destroyed || !isStreaming() || (typeof document !== 'undefined' && document.visibilityState === 'hidden')) {
        try {
          await sentinel.release();
        } catch {}
        return;
      }
      wakeSentinel = sentinel;
      sentinel.addEventListener?.('release', () => {
        if (wakeSentinel === sentinel) {
          wakeSentinel = null;
          syncRows();
        }
      });
      syncRows();
    } catch {
      // Silencioso em navegadores sem permissão ou modo economia extremo do SO.
    } finally {
      lockPending = false;
    }
  }

  async function releaseWakeLock() {
    const sentinel = wakeSentinel;
    wakeSentinel = null;
    if (!sentinel) return;
    try {
      await sentinel.release();
    } catch {}
    syncRows();
  }

  function sync() {
    if (destroyed) return;
    const streaming = Boolean(isStreaming());
    const handsOff = Boolean(isHandsOff());

    if (streaming && (typeof document === 'undefined' || document.visibilityState !== 'hidden')) {
      acquireWakeLock();
    } else if (!streaming) {
      releaseWakeLock();
    }

    if (!oledEco || !streaming || !handsOff) {
      clearIdleTimer();
      setDimmed(false);
    } else if (!dimmed) {
      scheduleIdleCheck();
    }
    syncRows();
  }

  /**
   * Acorda instantaneamente o HUD/bordas em 0 ms e reinicia o temporizador de Economia OLED.
   */
  function poke() {
    if (destroyed) return;
    // Remoção síncrona imediata em 0 ms
    if (stage && stage.dataset && 'oledDim' in stage.dataset) {
      delete stage.dataset.oledDim;
    }
    dimmed = false;
    lastActivityAt = Date.now();
    clearIdleTimer();
    if (oledEco && isStreaming() && isHandsOff()) {
      scheduleIdleCheck();
    }
  }

  function setOledEco(flag) {
    const next = Boolean(flag);
    if (oledEco === next) return oledEco;
    oledEco = next;
    persist();
    if (!oledEco) {
      clearIdleTimer();
      setDimmed(false);
      notify?.('Economia OLED desligada.');
    } else {
      lastActivityAt = Date.now();
      scheduleIdleCheck();
      notify?.(`Economia OLED ligada (escurece selos após ${Math.round(timeoutMs / 1000)}s sem mexer).`);
    }
    syncRows();
    return oledEco;
  }

  function handleActivity() {
    poke();
  }

  function handleVisibilityChange() {
    if (destroyed) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      poke();
      if (isStreaming()) {
        acquireWakeLock();
      }
    } else {
      clearIdleTimer();
    }
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('pointerdown', handleActivity, { passive: true, capture: true });
    window.addEventListener('keydown', handleActivity, { passive: true, capture: true });
  }
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', handleVisibilityChange);
  }

  // Checagem leve periódica (5s) para reagir automaticamente quando o vídeo começa/para
  // mesmo que o integrador não chame sync() em todo evento intermediário.
  pollTimer = setInterval(() => {
    if (!destroyed) sync();
  }, 5000);

  function buildToggleRow() {
    const card = document.createElement('div');
    card.className = 'kh-wake-card';

    const label = document.createElement('label');
    label.className = 'kh-vx-toggle-row';

    const info = document.createElement('span');
    info.className = 'kh-vx-toggle-info';

    const title = document.createElement('strong');
    title.className = 'kh-vx-toggle-title';
    title.textContent = 'Economia OLED';

    const hint = document.createElement('span');
    hint.className = 'kh-vx-toggle-hint';
    hint.textContent = `Escurece bordas e selos após ${Math.round(timeoutMs / 1000)}s sem mexer (o vídeo continua 100% aceso)`;

    info.append(title, hint);

    const input = document.createElement('input');
    input.type = 'checkbox';
    input.className = 'kh-vx-check';
    input.addEventListener('change', () => setOledEco(input.checked));

    const pill = document.createElement('span');
    pill.className = 'kh-vx-switch-pill';
    pill.setAttribute('aria-hidden', 'true');

    label.append(info, input, pill);

    const wakeStatus = document.createElement('div');
    wakeStatus.className = 'kh-wake-status';

    card.append(label, wakeStatus);

    function refresh() {
      input.checked = oledEco;
      pill.textContent = oledEco ? 'ON' : 'OFF';
      label.classList.toggle('is-on', oledEco);

      const supported = isWakeLockSupported();
      const locked = isWakeLockActive();
      wakeStatus.classList.toggle('is-locked', locked);
      if (locked) {
        wakeStatus.textContent = '☀ Wake-Lock ativo · Tela sempre acesa durante vídeo';
      } else if (supported) {
        wakeStatus.textContent = '☀ Wake-Lock pronto · Tela sempre acesa durante vídeo';
      } else {
        wakeStatus.textContent = 'ℹ Tela sempre acesa durante vídeo (Wake-Lock gerenciado pelo sistema)';
      }
    }

    refresh();
    rowUpdaters.add(refresh);
    return card;
  }

  function getState() {
    return {
      oledEco,
      dimmed,
      wakeLockActive: isWakeLockActive(),
      wakeLockSupported: isWakeLockSupported(),
    };
  }

  function destroy() {
    destroyed = true;
    rowUpdaters.clear();
    clearIdleTimer();
    if (pollTimer !== null) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('pointerdown', handleActivity, { capture: true });
      window.removeEventListener('keydown', handleActivity, { capture: true });
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    }
    setDimmed(false);
    releaseWakeLock();
  }

  sync();

  return {
    setOledEco,
    isOledEco: () => oledEco,
    isDimmed: () => dimmed,
    isWakeLockActive,
    isWakeLockSupported,
    poke,
    sync,
    getState,
    buildToggleRow,
    destroy,
  };
}
