// KamiHub v1.7.0 — Medidor Real de Polling Rate & Saúde do Controle Físico.
// Calcula taxa de polling real (amostras e mudanças de estado), jitter (desvio-padrão),
// ruído de repouso nos analógicos e detector de duplo clique / chattering (< 28 ms).
// Zero DOM obrigatório no núcleo: testável diretamente em Node --test e no navegador.

export const BUTTON_BIT_LABELS = Object.freeze([
  'D-Pad ↑',   // 0:  0x0001
  'D-Pad ↓',   // 1:  0x0002
  'D-Pad ←',   // 2:  0x0004
  'D-Pad →',   // 3:  0x0008
  'Start',     // 4:  0x0010
  'Select',    // 5:  0x0020
  'L3',        // 6:  0x0040
  'R3',        // 7:  0x0080
  'LB/L1',     // 8:  0x0100
  'RB/R1',     // 9:  0x0200
  'Guide',     // 10: 0x0400
  'Aux 11',    // 11: 0x0800
  'A',         // 12: 0x1000
  'B',         // 13: 0x2000
  'X',         // 14: 0x4000
  'Y',         // 15: 0x8000
]);

const DEFAULT_MAX_WINDOW = 240;
const BOUNCE_THRESHOLD_MS = 28;
const REST_MAG_THRESHOLD = 0.22;
const SWEEP_SPAN_THRESHOLD = 0.045;
const MAX_SAMPLE_DT_MS = 2000;
const ACTIVE_CHANGE_DT_MS = 120;
const HEALTH_STYLE_ID = 'kh-gh-inline-style';

function round1(n) {
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 10) / 10;
}

function round2(n) {
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100) / 100;
}

function normAxis(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  if (Math.abs(n) <= 1 && !Number.isInteger(n)) {
    return Math.max(-1, Math.min(1, n));
  }
  const scaled = n < 0 ? n / 32768 : n / 32767;
  return Math.max(-1, Math.min(1, scaled));
}

function normalizeSample(state) {
  const s = state && typeof state === 'object' ? state : {};
  const rawButtons = Number(s.buttons);
  return {
    buttons: Number.isFinite(rawButtons) ? ((Math.trunc(rawButtons) & 0xffff) >>> 0) : 0,
    lx: Number.isFinite(Number(s.lx)) ? Number(s.lx) : 0,
    ly: Number.isFinite(Number(s.ly)) ? Number(s.ly) : 0,
    rx: Number.isFinite(Number(s.rx)) ? Number(s.rx) : 0,
    ry: Number.isFinite(Number(s.ry)) ? Number(s.ry) : 0,
    lt: Number.isFinite(Number(s.lt)) ? Number(s.lt) : 0,
    rt: Number.isFinite(Number(s.rt)) ? Number(s.rt) : 0,
  };
}

function statesDiffer(a, b) {
  if (!a || !b) return true;
  return (
    a.buttons !== b.buttons ||
    a.lx !== b.lx ||
    a.ly !== b.ly ||
    a.rx !== b.rx ||
    a.ry !== b.ry ||
    a.lt !== b.lt ||
    a.rt !== b.rt
  );
}

function computeStats(deltas) {
  const n = deltas.length;
  if (n === 0) return { hz: 0, meanMs: 0, jitterMs: 0 };
  let sum = 0;
  for (let i = 0; i < n; i++) sum += deltas[i];
  const mean = sum / n;
  if (mean <= 0) return { hz: 0, meanMs: 0, jitterMs: 0 };
  let varSum = 0;
  for (let i = 0; i < n; i++) {
    const diff = deltas[i] - mean;
    varSum += diff * diff;
  }
  const std = Math.sqrt(varSum / n);
  return {
    hz: round1(1000 / mean),
    meanMs: round2(mean),
    jitterMs: round2(std),
  };
}

function computeRmsNoisePct(mags) {
  const n = mags.length;
  if (n === 0) return 0;
  let sq = 0;
  for (let i = 0; i < n; i++) sq += mags[i] * mags[i];
  return round1(Math.sqrt(sq / n) * 100);
}

function pushRolling(arr, value, maxLen) {
  arr.push(value);
  if (arr.length > maxLen) arr.shift();
}

function nowMsFallback() {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

export function createGamepadHealthMonitor({
  maxWindow = DEFAULT_MAX_WINDOW,
  bounceThresholdMs = BOUNCE_THRESHOLD_MS,
} = {}) {
  const windowSize = Number.isFinite(Number(maxWindow)) && Number(maxWindow) >= 8
    ? Math.trunc(Number(maxWindow))
    : DEFAULT_MAX_WINDOW;
  const bounceLimit = Number.isFinite(Number(bounceThresholdMs)) && Number(bounceThresholdMs) > 0
    ? Number(bounceThresholdMs)
    : BOUNCE_THRESHOLD_MS;

  let samples = 0;
  let lastTs = null;
  let lastState = null;
  let lastChangeTs = null;
  let idleBetweenChanges = 0;

  let sampleDts = [];
  let changeDts = [];
  let leftRestMags = [];
  let rightRestMags = [];

  function makeStickTracker() {
    return { prev2: null, prev1: null, pending: null };
  }
  let leftStick = makeStickTracker();
  let rightStick = makeStickTracker();

  function trackStickRest(tracker, magsArr, rawX, rawY) {
    const x = normAxis(rawX);
    const y = normAxis(rawY);
    const mag = Math.hypot(x, y);
    const pt = { x, y, mag };

    let isSweep = false;
    if (tracker.prev2 && tracker.prev1) {
      const v1x = tracker.prev1.x - tracker.prev2.x;
      const v1y = tracker.prev1.y - tracker.prev2.y;
      const v2x = x - tracker.prev1.x;
      const v2y = y - tracker.prev1.y;
      const dot = v1x * v2x + v1y * v2y;
      const span = Math.hypot(x - tracker.prev2.x, y - tracker.prev2.y);
      if (dot > 0 && span > SWEEP_SPAN_THRESHOLD) {
        isSweep = true;
      }
    }

    if (mag > REST_MAG_THRESHOLD || isSweep) {
      // Movimento ativo de polegar atravessando o centro: descarta amostra pendente
      tracker.pending = null;
    } else {
      if (tracker.pending !== null) {
        pushRolling(magsArr, tracker.pending.mag, windowSize);
      }
      tracker.pending = pt;
    }

    tracker.prev2 = tracker.prev1;
    tracker.prev1 = pt;
  }

  let prevButtons = 0;
  let hasPrevButtons = false;
  let lastReleaseTs = new Array(16).fill(null);
  let bounceCounts = new Array(16).fill(0);
  let totalBounces = 0;

  function reset() {
    samples = 0;
    lastTs = null;
    lastState = null;
    lastChangeTs = null;
    idleBetweenChanges = 0;
    sampleDts = [];
    changeDts = [];
    leftRestMags = [];
    rightRestMags = [];
    leftStick = makeStickTracker();
    rightStick = makeStickTracker();
    prevButtons = 0;
    hasPrevButtons = false;
    lastReleaseTs = new Array(16).fill(null);
    bounceCounts = new Array(16).fill(0);
    totalBounces = 0;
  }

  function recordSample(state, timestampMs) {
    const cur = normalizeSample(state);
    const ts = Number.isFinite(Number(timestampMs)) ? Number(timestampMs) : nowMsFallback();

    samples += 1;

    if (lastTs !== null) {
      const dt = ts - lastTs;
      if (dt > 0 && dt <= MAX_SAMPLE_DT_MS) {
        pushRolling(sampleDts, dt, windowSize);
      }
    }

    const changed = lastState !== null && statesDiffer(lastState, cur);
    if (lastState === null) {
      lastChangeTs = ts;
      idleBetweenChanges = 0;
    } else if (changed) {
      if (lastChangeTs !== null) {
        const changeDt = ts - lastChangeTs;
        const isContinuous = idleBetweenChanges === 0 || changeDt <= ACTIVE_CHANGE_DT_MS;
        if (changeDt > 0 && changeDt <= MAX_SAMPLE_DT_MS && isContinuous) {
          pushRolling(changeDts, changeDt, windowSize);
        }
      }
      lastChangeTs = ts;
      idleBetweenChanges = 0;
    } else {
      idleBetweenChanges += 1;
    }

    // Ruído de repouso nos analógicos (somente quando perto do centro e sem varredura ativa)
    trackStickRest(leftStick, leftRestMags, cur.lx, cur.ly);
    trackStickRest(rightStick, rightRestMags, cur.rx, cur.ry);

    // Detector de duplo clique / chattering por bit (0..15): press -> release -> press em < 28 ms
    if (hasPrevButtons) {
      const changedBits = (prevButtons ^ cur.buttons) & 0xffff;
      if (changedBits !== 0) {
        for (let bit = 0; bit < 16; bit++) {
          const mask = 1 << bit;
          if ((changedBits & mask) === 0) continue;
          const isPressed = (cur.buttons & mask) !== 0;
          if (!isPressed) {
            // Transição press -> release
            lastReleaseTs[bit] = ts;
          } else {
            // Transição release -> press
            const relTs = lastReleaseTs[bit];
            if (relTs !== null) {
              const gap = ts - relTs;
              if (gap >= 0 && gap < bounceLimit) {
                bounceCounts[bit] += 1;
                totalBounces += 1;
              }
            }
          }
        }
      }
    }

    prevButtons = cur.buttons;
    hasPrevButtons = true;
    lastTs = ts;
    lastState = cur;
  }

  function getSummary() {
    const sampleStats = computeStats(sampleDts);
    const changeStats = computeStats(changeDts);
    const primary = changeDts.length > 0 ? changeStats : sampleStats;

    const leftNoisePct = computeRmsNoisePct(leftRestMags);
    const rightNoisePct = computeRmsNoisePct(rightRestMags);

    const bouncesByButton = {};
    const suspectedButtons = [];
    for (let bit = 0; bit < 16; bit++) {
      if (bounceCounts[bit] > 0) {
        const label = BUTTON_BIT_LABELS[bit] || `Bit ${bit}`;
        bouncesByButton[label] = bounceCounts[bit];
        suspectedButtons.push(label);
      }
    }

    const hz = primary.hz;
    const meanMs = primary.meanMs;
    const jitterMs = primary.jitterMs;

    let grade = 'ok';
    let verdict = 'Mova os analógicos ou aperte botões para medir a saúde do controle.';

    if (samples >= 2) {
      const maxNoise = Math.max(leftNoisePct, rightNoisePct);
      const severeBounce = totalBounces >= 2;
      const minorBounce = totalBounces === 1;
      const severeNoise = maxNoise >= 12;
      const warnNoise = maxNoise >= 5;
      const severePolling = (hz > 0 && hz < 45) || jitterMs >= 8;
      const warnPolling = (hz > 0 && hz < 90) || jitterMs >= 3.5;

      if (severeBounce || severeNoise || severePolling) {
        grade = 'bad';
      } else if (minorBounce || warnNoise || warnPolling) {
        grade = 'warn';
      } else {
        grade = 'ok';
      }

      if (severeBounce) {
        verdict = `Duplo clique (chattering) detectado em ${suspectedButtons.join(', ')} — micro-switch pode estar gasto.`;
      } else if (severeNoise) {
        verdict = `Ruído/drift elevado em repouso (${round1(maxNoise)}%) — aumente a zona morta ou recalibre o controle.`;
      } else if (severePolling) {
        verdict = `Polling instável (${hz} Hz · jitter ${jitterMs} ms) — prefira cabo USB ou receptor 2.4 GHz.`;
      } else if (minorBounce) {
        verdict = `Possível repique isolado em ${suspectedButtons.join(', ')} — observe se o botão dispara duas vezes.`;
      } else if (warnNoise) {
        verdict = `Leve ruído em repouso (${round1(maxNoise)}%) — uma pequena zona morta já resolve.`;
      } else if (warnPolling) {
        verdict = `Polling moderado (${hz} Hz · jitter ${jitterMs} ms) — jogável, mas cabo USB reduz o atraso.`;
      } else {
        verdict = 'Controle saudável: polling estável, baixo jitter e sem duplo clique.';
      }
    }

    return {
      samples,
      hz,
      sampleHz: sampleStats.hz,
      changeHz: changeStats.hz,
      meanMs,
      jitterMs,
      leftNoisePct,
      rightNoisePct,
      bouncesByButton,
      totalBounces,
      suspectedButtons,
      verdict,
      grade,
    };
  }

  return {
    recordSample,
    getSummary,
    reset,
  };
}

function ensureHealthStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById(HEALTH_STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = HEALTH_STYLE_ID;
  style.textContent = [
    '.kh-gh-panel{display:flex;flex-direction:column;gap:8px;padding:9px;background:var(--noite,#0C1329);border:2px solid var(--contorno,#060A18);outline:1px solid var(--borda,#34447D);outline-offset:-3px;box-shadow:var(--sombra-sm,2px 2px 0 #060A18);color:var(--texto,var(--branco,#F4F1FF));font-family:var(--fonte-texto,"VT323",monospace);font-size:17px;line-height:1.2;}',
    '.kh-gh-head{display:flex;align-items:center;justify-content:space-between;gap:8px;}',
    '.kh-gh-title{font-family:var(--fonte-pixel,"Press Start 2P",monospace);font-size:8px;text-transform:uppercase;color:var(--destaque-texto,var(--ouro,#F7C53D));letter-spacing:0.04em;}',
    '.kh-gh-badge{padding:3px 6px;border:2px solid var(--contorno,#060A18);font-family:var(--fonte-pixel,"Press Start 2P",monospace);font-size:7px;line-height:1;text-transform:uppercase;}',
    '.kh-gh-badge.is-ok{background:#1F7A4C;color:#F4FFF8;}',
    '.kh-gh-badge.is-warn{background:var(--ouro,#F7C53D);color:var(--sobre-ouro,#060A18);}',
    '.kh-gh-badge.is-bad{background:var(--vermelho,#D22B2B);color:#FFFFFF;}',
    '.kh-gh-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;}',
    '.kh-gh-stat{display:flex;flex-direction:column;gap:2px;padding:6px 7px;background:var(--painel,#121B3A);border:2px solid var(--contorno,#060A18);}',
    '.kh-gh-lbl{font-size:14.5px;color:var(--ciano,#9ADCF8);}',
    '.kh-gh-val{font-family:var(--fonte-pixel,"Press Start 2P",monospace);font-size:8.5px;color:var(--texto,#F4F1FF);}',
    '.kh-gh-val.is-warn{color:var(--ouro,#F7C53D);}',
    '.kh-gh-val.is-bad{color:#FF7B86;}',
    '.kh-gh-verdict{margin:0;padding:6px 8px;background:var(--painel,#121B3A);border:2px solid var(--contorno,#060A18);font-size:16px;color:var(--texto,#F4F1FF);}',
    '.kh-gh-actions{display:flex;flex-wrap:wrap;gap:6px;align-items:center;}',
    '.kh-gh-btn{appearance:none;border-radius:0;padding:5px 9px;min-height:30px;background:var(--painel-claro,#1A2650);color:var(--texto,#F4F1FF);border:2px solid var(--contorno,#060A18);box-shadow:2px 2px 0 var(--contorno,#060A18);font-family:var(--fonte-texto,"VT323",monospace);font-size:16.5px;line-height:1;cursor:pointer;}',
    '.kh-gh-btn.is-primary{background:var(--ouro,#F7C53D);color:var(--sobre-ouro,#060A18);}',
    '.kh-gh-btn:hover:not(:disabled),.kh-gh-btn:focus-visible:not(:disabled){background:var(--ouro,#F7C53D);color:var(--sobre-ouro,#060A18);}',
    '.kh-gh-btn:disabled{opacity:0.55;cursor:wait;}',
    '.kh-gh-native{padding:6px 8px;background:#081024;border:2px solid var(--borda,#34447D);font-size:15.5px;color:var(--ciano,#9ADCF8);}',
    '.kh-gh-native[hidden]{display:none !important;}',
  ].join('\n');
  (document.head || document.documentElement).append(style);
}

function formatNativeProbeResult(data) {
  if (!data || typeof data !== 'object') {
    return 'Resposta inválida do medidor XInput nativo.';
  }
  const src = data.health && typeof data.health === 'object'
    ? data.health
    : data.sample && typeof data.sample === 'object'
      ? data.sample
      : data;

  const hz = Number(src.hz ?? src.effective_hz ?? src.polling_hz ?? src.sample_hz ?? 0);
  const meanMs = Number(src.mean_ms ?? src.meanMs ?? src.avg_ms ?? 0);
  const jitterMs = Number(src.jitter_ms ?? src.jitterMs ?? src.std_ms ?? 0);
  const samples = Number(src.samples ?? src.sample_count ?? 0);
  const slot = src.xinput_index ?? src.slot ?? null;

  if (!Number.isFinite(hz) || hz <= 0) {
    if (typeof src.message === 'string' && src.message.trim()) {
      return `XInput Nativo: ${src.message.trim()}`;
    }
    if (typeof src.error === 'string' && src.error.trim()) {
      return `XInput Nativo: ${src.error.trim()}`;
    }
    return 'XInput Nativo: nenhum controle ativo detectado durante a medição (mova o analógico ao clicar).';
  }

  const parts = [`⚡ XInput QPC: ${round1(hz)} Hz`];
  if (Number.isFinite(meanMs) && meanMs > 0) parts.push(`média ${round2(meanMs)} ms`);
  if (Number.isFinite(jitterMs) && jitterMs >= 0) parts.push(`jitter ${round2(jitterMs)} ms`);
  if (Number.isFinite(samples) && samples > 0) parts.push(`${Math.trunc(samples)} amostras`);
  if (slot !== null && slot !== undefined) parts.push(`slot ${slot}`);
  return parts.join(' · ');
}

export function mountGamepadHealthPanel({
  container = null,
  getRawState = null,
  nativeProbeUrl = null,
} = {}) {
  const monitor = createGamepadHealthMonitor();

  if (typeof document === 'undefined' || !container) {
    return {
      monitor,
      root: null,
      reset: () => monitor.reset(),
      update: () => monitor.getSummary(),
      runNativeProbe: async () => null,
      destroy: () => {},
    };
  }

  ensureHealthStyles();

  const root = document.createElement('section');
  root.className = 'kh-gh-panel';
  root.setAttribute('aria-label', 'Saúde do Controle Físico');

  const head = document.createElement('div');
  head.className = 'kh-gh-head';

  const title = document.createElement('strong');
  title.className = 'kh-gh-title';
  title.textContent = '🩺 Saúde do Controle';

  const badge = document.createElement('span');
  badge.className = 'kh-gh-badge is-ok';
  badge.textContent = 'OK';

  head.append(title, badge);

  const grid = document.createElement('div');
  grid.className = 'kh-gh-grid';

  function makeStat(labelText) {
    const box = document.createElement('div');
    box.className = 'kh-gh-stat';
    const lbl = document.createElement('span');
    lbl.className = 'kh-gh-lbl';
    lbl.textContent = labelText;
    const val = document.createElement('strong');
    val.className = 'kh-gh-val';
    val.textContent = '--';
    box.append(lbl, val);
    grid.append(box);
    return val;
  }

  const hzVal = makeStat('Polling Rate');
  const jitterVal = makeStat('Jitter (Desvio)');
  const noiseVal = makeStat('Ruído em Repouso');
  const bounceVal = makeStat('Duplo Clique (<28ms)');

  const verdictEl = document.createElement('p');
  verdictEl.className = 'kh-gh-verdict';
  verdictEl.setAttribute('role', 'status');

  const actions = document.createElement('div');
  actions.className = 'kh-gh-actions';

  const resetBtn = document.createElement('button');
  resetBtn.type = 'button';
  resetBtn.className = 'kh-gh-btn';
  resetBtn.textContent = '↺ Zerar Medição';

  actions.append(resetBtn);

  let nativeBtn = null;
  let nativeOut = null;
  let probing = false;

  async function runNativeProbe() {
    if (!nativeProbeUrl || probing || typeof fetch !== 'function') return null;
    probing = true;
    if (nativeBtn) {
      nativeBtn.disabled = true;
      nativeBtn.textContent = '⏳ Medindo XInput (QPC)…';
    }
    if (nativeOut) {
      nativeOut.hidden = false;
      nativeOut.textContent = 'Mova o analógico durante a medição nativa de alta precisão…';
    }
    try {
      const res = await fetch(String(nativeProbeUrl), {
        method: 'GET',
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = await res.json();
      if (nativeOut) {
        nativeOut.hidden = false;
        nativeOut.textContent = formatNativeProbeResult(data);
      }
      return data;
    } catch {
      if (nativeOut) {
        nativeOut.hidden = false;
        nativeOut.textContent = 'Medidor XInput 1000 Hz indisponível neste ambiente ou sem controle conectado.';
      }
      return null;
    } finally {
      probing = false;
      if (nativeBtn) {
        nativeBtn.disabled = false;
        nativeBtn.textContent = '⚡ Medir 1000 Hz Nativo (XInput)';
      }
    }
  }

  if (typeof nativeProbeUrl === 'string' && nativeProbeUrl.trim()) {
    nativeBtn = document.createElement('button');
    nativeBtn.type = 'button';
    nativeBtn.className = 'kh-gh-btn is-primary';
    nativeBtn.textContent = '⚡ Medir 1000 Hz Nativo (XInput)';
    nativeBtn.addEventListener('click', () => {
      runNativeProbe();
    });
    actions.append(nativeBtn);

    nativeOut = document.createElement('div');
    nativeOut.className = 'kh-gh-native';
    nativeOut.hidden = true;
    nativeOut.setAttribute('role', 'status');
  }

  root.append(head, grid, verdictEl, actions);
  if (nativeOut) root.append(nativeOut);
  container.append(root);

  function renderSummary(s) {
    badge.className = `kh-gh-badge is-${s.grade}`;
    badge.textContent = s.grade === 'bad' ? 'ALERTA' : s.grade === 'warn' ? 'ATENÇÃO' : 'OK';

    hzVal.textContent = s.hz > 0 ? `${s.hz} Hz (${s.meanMs} ms)` : 'Aguardando…';
    jitterVal.textContent = s.samples >= 2 ? `${s.jitterMs} ms` : '--';
    jitterVal.className = `kh-gh-val${s.jitterMs >= 8 ? ' is-bad' : s.jitterMs >= 3.5 ? ' is-warn' : ''}`;

    const maxNoise = Math.max(s.leftNoisePct, s.rightNoisePct);
    noiseVal.textContent = `E ${s.leftNoisePct}% · D ${s.rightNoisePct}%`;
    noiseVal.className = `kh-gh-val${maxNoise >= 12 ? ' is-bad' : maxNoise >= 5 ? ' is-warn' : ''}`;

    if (s.totalBounces > 0) {
      bounceVal.textContent = `${s.totalBounces}× (${s.suspectedButtons.slice(0, 3).join(', ')})`;
      bounceVal.className = `kh-gh-val${s.totalBounces >= 2 ? ' is-bad' : ' is-warn'}`;
    } else {
      bounceVal.textContent = '0 (Limpo)';
      bounceVal.className = 'kh-gh-val';
    }

    verdictEl.textContent = s.verdict;
  }

  resetBtn.addEventListener('click', () => {
    monitor.reset();
    renderSummary(monitor.getSummary());
  });

  renderSummary(monitor.getSummary());

  let rafId = null;
  let destroyed = false;
  let lastPaintAt = 0;

  function tick(now) {
    rafId = null;
    if (destroyed) return;
    if (document.hidden || !root.isConnected) return;

    if (typeof getRawState === 'function') {
      const raw = getRawState();
      if (raw && typeof raw === 'object') {
        monitor.recordSample(raw, now);
      }
    }

    if (now - lastPaintAt >= 160) {
      lastPaintAt = now;
      renderSummary(monitor.getSummary());
    }

    rafId = window.requestAnimationFrame(tick);
  }

  function startLoop() {
    if (destroyed || rafId !== null || typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') {
      return;
    }
    if (document.hidden || !root.isConnected) return;
    rafId = window.requestAnimationFrame(tick);
  }

  function stopLoop() {
    if (rafId !== null && typeof window !== 'undefined' && typeof window.cancelAnimationFrame === 'function') {
      window.cancelAnimationFrame(rafId);
      rafId = null;
    }
  }

  function handleVisibility() {
    if (document.hidden) stopLoop();
    else startLoop();
  }

  document.addEventListener('visibilitychange', handleVisibility);
  if (typeof getRawState === 'function') {
    startLoop();
  }

  function update() {
    const summary = monitor.getSummary();
    renderSummary(summary);
    return summary;
  }

  function destroy() {
    destroyed = true;
    stopLoop();
    document.removeEventListener('visibilitychange', handleVisibility);
    root.remove();
  }

  return {
    monitor,
    root,
    reset() {
      monitor.reset();
      renderSummary(monitor.getSummary());
    },
    update,
    runNativeProbe,
    destroy,
  };
}
