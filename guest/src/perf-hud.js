// Feature #15 — Mini-HUD de Performance 16-bit em 1 Linha (KamiHub v1.6.0)
// Pílula arrastável com snap nos 4 cantos (tl/tr/bl/br), LED de qualidade e zero alocação DOM no loop de stats.

const VALID_CORNERS = new Set(['tl', 'tr', 'bl', 'br']);

function readNum(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}

function normalizeRoute(raw) {
  if (typeof raw !== 'string') return '';
  const clean = raw.trim();
  if (!clean) return '';
  const lower = clean.toLowerCase();
  if (lower === 'lan') return 'LAN';
  if (lower === 'p2p') return 'P2P';
  if (lower === 'relay') return 'Relay';
  if (lower === 'native') return 'Nativo';
  if (lower === 'connecting') return 'Conectando';
  return clean.toUpperCase();
}

function extractMetrics(stats) {
  if (!stats || typeof stats !== 'object') {
    return { fps: null, rtt: null, loss: null, route: '' };
  }
  const fps = readNum(stats.fps);
  const rtt = readNum(stats.rttMs ?? stats.rtt_ms ?? stats.pingMs ?? stats.rtt);
  const loss = readNum(stats.lossPct ?? stats.loss_pct ?? stats.packetLossPct);
  const route = normalizeRoute(stats.route);
  return { fps, rtt, loss, route };
}

/**
 * Formata as métricas principais em 1 única linha compacta:
 * ex.: `"60 FPS · 12 ms · P2P"` ou `"60 FPS · 12 ms · P2P · 2.1% perda"` quando `lossPct >= 0.5`.
 */
export function formatPerfHudText(stats) {
  const { fps, rtt, loss, route } = extractMetrics(stats);
  const fpsPart = fps !== null ? `${Math.round(fps)} FPS` : '— FPS';
  const rttPart = rtt !== null ? `${Math.round(rtt)} ms` : '— ms';
  const routePart = route || '—';
  const base = `${fpsPart} · ${rttPart} · ${routePart}`;
  if (loss !== null && loss >= 0.5) {
    return `${base} · ${loss.toFixed(1)}% perda`;
  }
  return base;
}

/**
 * Classifica a saúde da conexão para o LED 16-bit:
 * - verde (`good`): `rtt <= 25 ms && loss < 1%`
 * - amarelo (`warn`): `rtt <= 70 ms && loss < 3%` (fora da zona verde)
 * - vermelho (`bad`): `rtt > 70 ms || loss >= 3%`
 */
export function resolvePerfHudLevel(stats) {
  const { rtt, loss } = extractMetrics(stats);
  if (rtt === null && loss === null) return 'idle';
  const effLoss = loss === null ? 0 : loss;
  if ((rtt !== null && rtt > 70) || effLoss >= 3) return 'bad';
  if ((rtt !== null && rtt <= 25) && effLoss < 1) return 'good';
  return 'warn';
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

export function createPerfHud({
  stage = null,
  storageKey = 'kh.perfHud.v1',
  defaultEnabled = false,
  defaultCorner = 'tr',
} = {}) {
  const saved = readStorage(storageKey);
  let enabled = typeof saved?.enabled === 'boolean' ? saved.enabled : Boolean(defaultEnabled);
  let corner = VALID_CORNERS.has(saved?.corner)
    ? saved.corner
    : VALID_CORNERS.has(defaultCorner)
      ? defaultCorner
      : 'tr';

  let lastStats = null;
  let lastText = '';
  let lastLevel = '';
  let destroyed = false;

  const rowUpdaters = new Set();

  function persist() {
    writeStorage(storageKey, { enabled, corner });
  }

  // -------------------- Pílula 16-bit em 1 linha (zero GC no loop) --------------------

  let pill = null;
  let ledEl = null;
  let textEl = null;
  let dragState = null;

  if (stage && typeof document !== 'undefined') {
    pill = document.createElement('div');
    pill.id = 'kh-perf-hud';
    pill.className = 'kh-perf-hud';
    pill.dataset.corner = corner;
    pill.dataset.level = 'idle';
    pill.hidden = !enabled;
    pill.setAttribute('role', 'status');
    pill.setAttribute('aria-live', 'off');
    pill.title = 'Mini-HUD de Performance · arraste para encaixar em qualquer canto';

    ledEl = document.createElement('span');
    ledEl.className = 'kh-perf-led';
    ledEl.setAttribute('aria-hidden', 'true');

    textEl = document.createElement('span');
    textEl.className = 'kh-perf-text';
    textEl.textContent = formatPerfHudText(null);
    lastText = textEl.textContent;
    lastLevel = 'idle';

    pill.append(ledEl, textEl);

    pill.addEventListener('pointerdown', (e) => {
      if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
      e.stopPropagation();
      const stageRect = stage.getBoundingClientRect();
      const pillRect = pill.getBoundingClientRect();
      if (!stageRect.width || !stageRect.height) return;
      dragState = {
        pointerId: e.pointerId,
        offsetX: e.clientX - pillRect.left,
        offsetY: e.clientY - pillRect.top,
        width: pillRect.width,
        height: pillRect.height,
        stageRect,
      };
      pill.classList.add('is-dragging');
      pill.style.left = `${(pillRect.left - stageRect.left).toFixed(1)}px`;
      pill.style.top = `${(pillRect.top - stageRect.top).toFixed(1)}px`;
      pill.style.right = 'auto';
      pill.style.bottom = 'auto';
      try {
        pill.setPointerCapture(e.pointerId);
      } catch {}
    });

    pill.addEventListener('pointermove', (e) => {
      if (!dragState || e.pointerId !== dragState.pointerId) return;
      e.stopPropagation();
      const { stageRect, offsetX, offsetY, width, height } = dragState;
      const maxX = Math.max(4, stageRect.width - width - 4);
      const maxY = Math.max(4, stageRect.height - height - 4);
      const nextX = Math.max(4, Math.min(maxX, e.clientX - stageRect.left - offsetX));
      const nextY = Math.max(4, Math.min(maxY, e.clientY - stageRect.top - offsetY));
      pill.style.left = `${nextX.toFixed(1)}px`;
      pill.style.top = `${nextY.toFixed(1)}px`;
    });

    const finishDrag = (e) => {
      if (!dragState || e.pointerId !== dragState.pointerId) return;
      e.stopPropagation();
      const stageRect = stage.getBoundingClientRect();
      const pillRect = pill.getBoundingClientRect();
      const cx = pillRect.left + pillRect.width / 2 - stageRect.left;
      const cy = pillRect.top + pillRect.height / 2 - stageRect.top;
      const horiz = cx < stageRect.width / 2 ? 'l' : 'r';
      const vert = cy < stageRect.height / 2 ? 't' : 'b';
      const snapped = `${vert}${horiz}`;

      dragState = null;
      pill.classList.remove('is-dragging');
      pill.style.left = '';
      pill.style.top = '';
      pill.style.right = '';
      pill.style.bottom = '';
      try {
        pill.releasePointerCapture(e.pointerId);
      } catch {}
      setCorner(snapped);
    };

    pill.addEventListener('pointerup', finishDrag);
    pill.addEventListener('pointercancel', finishDrag);

    stage.append(pill);
  }

  function syncRows() {
    for (const fn of [...rowUpdaters]) {
      fn();
    }
  }

  function renderStats(stats) {
    if (!pill || !textEl) return;
    const nextText = formatPerfHudText(stats);
    const nextLevel = resolvePerfHudLevel(stats);
    if (nextText !== lastText) {
      lastText = nextText;
      textEl.textContent = nextText;
    }
    if (nextLevel !== lastLevel) {
      lastLevel = nextLevel;
      pill.dataset.level = nextLevel;
    }
  }

  function update(stats) {
    if (destroyed) return;
    lastStats = stats || null;
    if (!enabled) return;
    renderStats(lastStats);
  }

  function setEnabled(flag) {
    const next = Boolean(flag);
    if (enabled === next) return enabled;
    enabled = next;
    persist();
    if (pill) {
      pill.hidden = !enabled;
      if (enabled) renderStats(lastStats);
    }
    syncRows();
    return enabled;
  }

  function setCorner(nextCorner) {
    if (!VALID_CORNERS.has(nextCorner)) return corner;
    corner = nextCorner;
    persist();
    if (pill) pill.dataset.corner = corner;
    syncRows();
    return corner;
  }

  function getState() {
    return { enabled, corner };
  }

  // -------------------- Linha Toggle 16-bit reutilizável --------------------

  function buildToggleRow() {
    const wrap = document.createElement('div');
    wrap.className = 'kh-perf-toggle-card';

    const label = document.createElement('label');
    label.className = 'kh-vx-toggle-row';

    const info = document.createElement('span');
    info.className = 'kh-vx-toggle-info';

    const title = document.createElement('strong');
    title.className = 'kh-vx-toggle-title';
    title.textContent = 'Mini-HUD de Performance';

    const hint = document.createElement('span');
    hint.className = 'kh-vx-toggle-hint';
    hint.textContent = 'FPS, ping e rota em 1 linha discreta (arraste para qualquer canto)';

    info.append(title, hint);

    const input = document.createElement('input');
    input.type = 'checkbox';
    input.className = 'kh-vx-check';
    input.addEventListener('change', () => setEnabled(input.checked));

    const pillState = document.createElement('span');
    pillState.className = 'kh-vx-switch-pill';
    pillState.setAttribute('aria-hidden', 'true');

    label.append(info, input, pillState);

    // Atalho rápido de canto (↖ ↗ ↙ ↘)
    const cornerRow = document.createElement('div');
    cornerRow.className = 'kh-perf-corners';
    const cornerLbl = document.createElement('span');
    cornerLbl.className = 'kh-perf-corners-lbl';
    cornerLbl.textContent = 'Canto:';
    cornerRow.append(cornerLbl);

    const cornerDefs = [
      { id: 'tl', label: '↖ Sup-Esq' },
      { id: 'tr', label: '↗ Sup-Dir' },
      { id: 'bl', label: '↙ Inf-Esq' },
      { id: 'br', label: '↘ Inf-Dir' },
    ];
    const cornerBtns = new Map();
    for (const def of cornerDefs) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'kh-perf-corner-btn';
      btn.textContent = def.label;
      btn.addEventListener('click', () => setCorner(def.id));
      cornerBtns.set(def.id, btn);
      cornerRow.append(btn);
    }

    wrap.append(label, cornerRow);

    function sync() {
      input.checked = enabled;
      pillState.textContent = enabled ? 'ON' : 'OFF';
      label.classList.toggle('is-on', enabled);
      cornerRow.hidden = !enabled;
      for (const [id, btn] of cornerBtns.entries()) {
        const active = corner === id;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      }
    }

    sync();
    rowUpdaters.add(sync);
    return wrap;
  }

  function destroy() {
    destroyed = true;
    rowUpdaters.clear();
    dragState = null;
    if (pill) {
      pill.remove();
      pill = null;
      ledEl = null;
      textEl = null;
    }
  }

  return {
    update,
    setEnabled,
    isEnabled: () => enabled,
    setCorner,
    getCorner: () => corner,
    getState,
    buildToggleRow,
    destroy,
  };
}
