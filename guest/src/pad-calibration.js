import { sanitizeGamepadState } from './pad-mapping.js?v=162';

// Leituras em unidades XInput para que a Web Gamepad API e o daemon usem a mesma curva.
const AXES = ['lx', 'ly', 'rx', 'ry'];
const STICKS = [['lx', 'ly'], ['rx', 'ry']];
const REST_MS = 1800;
const MOVEMENT_MS = 12000;
const RELEASE_MS = 500;
const UNSTABLE = 'Repouso instável. Solte o controle e tente de novo.';

export function centeredAxis(raw, center = 0) {
  const delta = raw - center;
  // Após compensar o desvio, manter os dois extremos alcançáveis.
  return center ? delta * 32767 / (32767 - Math.sign(delta) * center) : delta;
}

function gain(limit, zone) {
  return Math.min(135, Math.max(100, Math.round((100 - zone) / (limit - zone / 100))));
}

function idle(readings) {
  const center = {};
  for (const axis of AXES) {
    center[axis] = Math.round(readings.reduce((sum, raw) => sum + raw[axis], 0) / readings.length);
  }
  if (STICKS.some(([x, y]) => Math.hypot(center[x], center[y]) > 0.22 * 32767)) return null;
  const zones = STICKS.map(([x, y]) => {
    const peak = Math.max(...readings.map(s =>
      Math.hypot(centeredAxis(s[x], center[x]), centeredAxis(s[y], center[y])) / 32767));
    return Math.max(3, Math.ceil(peak * 100) + 2);
  });
  const triggerZone = 2 + Math.ceil(Math.max(...readings.map(s => Math.max(s.lt, s.rt))) / 2.55);
  if (zones.some(z => z > 12) || triggerZone > 14 || readings.some(s => s.buttons)) return null;
  return { center, leftZone: zones[0], rightZone: zones[1], triggerZone };
}

// Cada extremo precisa de duas amostras. Impulsos isolados não qualificam o alcance.
export function autoCalibration() {
  const rest = [];
  const peak = Array(10).fill(0);
  const confirmed = Array(10).fill(0);
  let base;
  let last;
  let released;
  let reached;
  let idleProfile;
  const run = { phase: 'rest', progress: 0, sample };
  function fail(message) {
    run.phase = 'error';
    run.error = message;
  }

  function sample(raw, now) {
    if (run.phase === 'done' || run.phase === 'error') return;
    if (!raw || ![...AXES, 'lt', 'rt'].every(axis => Number.isFinite(raw[axis]))) {
      return fail('Controle desconectado. Conecte e repita a medição.');
    }
    base ??= now;
    if (now - last > 550) return fail('Leitura interrompida. Tente de novo.');
    if (now - last < 8) return;
    last = now;
    const elapsed = now - base;
    if (run.phase === 'rest') {
      rest.push({ ...raw });
      run.progress = Math.min(100, Math.round(elapsed * 100 / REST_MS));
      if (elapsed < REST_MS) return;
      idleProfile = idle(rest);
      if (rest.length < 20 || !idleProfile) return fail(UNSTABLE);
      run.phase = 'move';
      base = now;
      run.progress = 0;
      return;
    }

    const { center, leftZone, rightZone, triggerZone } = idleProfile;
    const axes = AXES.map(k => centeredAxis(raw[k], center[k]) / 32767);
    const sticks = [Math.hypot(axes[0], axes[1]), Math.hypot(axes[2], axes[3])];
    const trigger = Math.max(raw.lt, raw.rt) / 255;
    if (run.phase === 'move') {
      const range = [...axes.flatMap(v => [v, -v]), raw.lt / 255, raw.rt / 255];
      for (let i = 0; i < range.length; i++) {
        const value = range[i];
        confirmed[i] = Math.max(confirmed[i], Math.min(peak[i], value));
        peak[i] = Math.max(peak[i], value);
      }
      const complete = confirmed.filter(v => v >= 0.68).length;
      run.progress = 10 * complete;
      run.left = confirmed.slice(0, 4).every(v => v >= 0.68);
      run.right = confirmed.slice(4, 8).every(v => v >= 0.68);
      run.lt = confirmed[8] >= 0.68;
      run.rt = confirmed[9] >= 0.68;
      // O último eixo ainda pode estar subindo. Dê tempo de chegar ao pico
      // para não calcular a sensibilidade pelo limiar de detecção.
      if (complete === 10) reached ??= now;
      if (complete === 10 && elapsed > 1500 && now - reached >= 650) {
        run.phase = 'release';
        run.progress = 0;
        base = now;
      } else if (elapsed >= MOVEMENT_MS) {
        return fail('Alcance incompleto. Gire os dois analógicos até a borda e aperte LT e RT.');
      }
      return;
    }
    if (elapsed > 5000) return fail(UNSTABLE);
    if (raw.buttons || sticks[0] * 100 > leftZone || sticks[1] * 100 > rightZone ||
        trigger * 100 > triggerZone) {
      released = undefined;
      run.progress = 0;
      return;
    }
    released ??= now;
    run.progress = Math.min(100, Math.round((now - released) * 100 / RELEASE_MS));
    if (now - released < RELEASE_MS) return;
    const leftDz = round3(clamp(leftZone / 100, 0, 0.45));
    const rightDz = round3(clamp(rightZone / 100, 0, 0.45));
    run.result = {
      ...idleProfile,
      leftGain: gain(Math.min(...confirmed.slice(0, 4)), leftZone),
      rightGain: gain(Math.min(...confirmed.slice(4, 8)), rightZone),
      triggerGain: gain(Math.min(...confirmed.slice(8)), triggerZone),
      leftDeadzoneX: leftDz,
      leftDeadzoneY: leftDz,
      rightDeadzoneX: rightDz,
      rightDeadzoneY: rightDz,
      leftOuter: 1,
      rightOuter: 1,
    };
    run.phase = 'done';
  }
  return run;
}

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const round3 = value => Math.round(value * 1000) / 1000;
const round2 = value => Math.round(value * 100) / 100;

export const controls = [
  ['leftZone', 'Zona morta · esquerdo', 0, 50, 10],
  ['leftGain', 'Sensibilidade · esquerdo', 25, 200, 100],
  ['rightZone', 'Zona morta · direito', 0, 50, 10],
  ['rightGain', 'Sensibilidade · direito', 25, 200, 100],
  ['triggerZone', 'Início de LT e RT', 0, 50, 5],
  ['triggerGain', 'Sensibilidade de LT e RT', 25, 200, 100],
];

// Sliders cirúrgicos anti-drift (em frações normalizadas 0..0.45 e 0.65..1.00).
export const SURGICAL_CONTROLS = Object.freeze([
  Object.freeze({ key: 'leftDeadzoneX', label: 'Zona morta Esq. X', min: 0, max: 45, fallback: 10, scale: 100, unit: '%' }),
  Object.freeze({ key: 'leftDeadzoneY', label: 'Zona morta Esq. Y', min: 0, max: 45, fallback: 10, scale: 100, unit: '%' }),
  Object.freeze({ key: 'leftOuter', label: 'Booster alcance Esq. (Outer)', min: 65, max: 100, fallback: 100, scale: 100, unit: '%' }),
  Object.freeze({ key: 'rightDeadzoneX', label: 'Zona morta Dir. X', min: 0, max: 45, fallback: 10, scale: 100, unit: '%' }),
  Object.freeze({ key: 'rightDeadzoneY', label: 'Zona morta Dir. Y', min: 0, max: 45, fallback: 10, scale: 100, unit: '%' }),
  Object.freeze({ key: 'rightOuter', label: 'Booster alcance Dir. (Outer)', min: 65, max: 100, fallback: 100, scale: 100, unit: '%' }),
]);

export function normalizeSettings(value) {
  const src = value && typeof value === 'object' ? value : {};
  const profile = {};
  for (const [key, , min, max, fallback] of controls) {
    let number = src[key];
    // Retrocompatibilidade com formato leftDeadzone / rightDeadzone (0..0.45).
    if (!Number.isFinite(number) && key === 'leftZone' && Number.isFinite(src.leftDeadzone)) {
      number = src.leftDeadzone * 100;
    } else if (!Number.isFinite(number) && key === 'rightZone' && Number.isFinite(src.rightDeadzone)) {
      number = src.rightDeadzone * 100;
    }
    profile[key] = Number.isFinite(number) ? Math.max(min, Math.min(max, Math.round(number))) : fallback;
  }

  const leftBaseDz = Number.isFinite(src.leftDeadzone)
    ? clamp(src.leftDeadzone, 0, 0.45)
    : clamp(profile.leftZone / 100, 0, 0.45);
  const rightBaseDz = Number.isFinite(src.rightDeadzone)
    ? clamp(src.rightDeadzone, 0, 0.45)
    : clamp(profile.rightZone / 100, 0, 0.45);

  profile.leftDeadzoneX = round3(Number.isFinite(src.leftDeadzoneX) ? clamp(src.leftDeadzoneX, 0, 0.45) : leftBaseDz);
  profile.leftDeadzoneY = round3(Number.isFinite(src.leftDeadzoneY) ? clamp(src.leftDeadzoneY, 0, 0.45) : leftBaseDz);
  profile.rightDeadzoneX = round3(Number.isFinite(src.rightDeadzoneX) ? clamp(src.rightDeadzoneX, 0, 0.45) : rightBaseDz);
  profile.rightDeadzoneY = round3(Number.isFinite(src.rightDeadzoneY) ? clamp(src.rightDeadzoneY, 0, 0.45) : rightBaseDz);
  profile.leftOuter = round2(Number.isFinite(src.leftOuter) ? clamp(src.leftOuter, 0.65, 1.0) : 1.0);
  profile.rightOuter = round2(Number.isFinite(src.rightOuter) ? clamp(src.rightOuter, 0.65, 1.0) : 1.0);

  const center = src.center;
  const axes = ['lx', 'ly', 'rx', 'ry'];
  if (axes.every(k => Number.isInteger(center?.[k]) && Math.abs(center[k]) <= 8192)) {
    profile.center = Object.fromEntries(axes.map(k => [k, center[k]]));
  }
  return profile;
}

export const normalizeCalibration = normalizeSettings;

export function webPadKey(pad) {
  return `web:${pad.index}:${(pad.id || 'Gamepad').slice(0, 120)}`;
}

function response(value, zone, gainPct) {
  const fraction = Math.max(0, value - zone / 100) / Math.max(0.05, 1 - zone / 100);
  return Math.min(1, fraction * gainPct / 100);
}

// Zona morta radial (quando X==Y) ou elíptica/axial independente X/Y + Booster de Alcance (Outer).
function tuneStick(state, xKey, yKey, zone, gainPct, dzX, dzY, outer = 1) {
  const nx = state[xKey] / 32767;
  const ny = state[yKey] / 32767;
  const effDzX = Number.isFinite(dzX) ? clamp(dzX, 0, 0.45) : clamp(zone / 100, 0, 0.45);
  const effDzY = Number.isFinite(dzY) ? clamp(dzY, 0, 0.45) : clamp(zone / 100, 0, 0.45);
  const effOuter = Number.isFinite(outer) ? clamp(outer, 0.65, 1.0) : 1.0;

  // Caso simétrico: usa zona morta radial pura para preservar perfeitamente a direção diagonal.
  if (Math.abs(effDzX - effDzY) < 1e-6) {
    const radius = Math.hypot(nx, ny);
    if (!radius) return;
    const span = Math.max(0.05, effOuter - effDzX);
    const mag = Math.min(1, (Math.max(0, radius - effDzX) / span) * (gainPct / 100));
    const scale = (mag * 32767) / radius;
    state[xKey] = Math.round(nx * scale) || 0;
    state[yKey] = Math.round(ny * scale) || 0;
    return;
  }

  // Caso cirúrgico assimétrico X/Y: elimina drift em um único eixo sem perder precisão no outro.
  const spanX = Math.max(0.05, effOuter - effDzX);
  const spanY = Math.max(0.05, effOuter - effDzY);
  let outX = Math.abs(nx) <= effDzX ? 0 : Math.sign(nx) * ((Math.abs(nx) - effDzX) / spanX) * (gainPct / 100);
  let outY = Math.abs(ny) <= effDzY ? 0 : Math.sign(ny) * ((Math.abs(ny) - effDzY) / spanY) * (gainPct / 100);
  const mag = Math.hypot(outX, outY);
  if (mag > 1) {
    outX /= mag;
    outY /= mag;
  }
  state[xKey] = Math.round(clamp(outX, -1, 1) * 32767) || 0;
  state[yKey] = Math.round(clamp(outY, -1, 1) * 32767) || 0;
}

export function tunePad(raw, key, settings) {
  const state = sanitizeGamepadState(raw);
  if (settings) {
    const norm = settings.leftDeadzoneX !== undefined && settings.leftOuter !== undefined
      ? settings
      : normalizeSettings(settings);
    if (norm.center) {
      for (const axis of ['lx', 'ly', 'rx', 'ry']) {
        state[axis] = centeredAxis(state[axis], norm.center[axis]);
      }
    }
    tuneStick(state, 'lx', 'ly', norm.leftZone, norm.leftGain, norm.leftDeadzoneX, norm.leftDeadzoneY, norm.leftOuter);
    tuneStick(state, 'rx', 'ry', norm.rightZone, norm.rightGain, norm.rightDeadzoneX, norm.rightDeadzoneY, norm.rightOuter);
    state.lt = Math.round(255 * response(state.lt / 255, norm.triggerZone, norm.triggerGain));
    state.rt = Math.round(255 * response(state.rt / 255, norm.triggerZone, norm.triggerGain));
  } else if (key?.startsWith('web:')) {
    // Preserva os limites do cliente anterior para controles sem perfil.
    for (const axis of ['lx', 'ly', 'rx', 'ry']) if (Math.abs(state[axis]) < 4915) state[axis] = 0;
    if (state.lt <= 20) state.lt = 0;
    if (state.rt <= 20) state.rt = 0;
  }
  return state;
}

export function applyCalibration(raw, keyOrSettings, maybeSettings) {
  if (keyOrSettings && typeof keyOrSettings === 'object' && maybeSettings === undefined) {
    return tunePad(raw, null, normalizeSettings(keyOrSettings));
  }
  return tunePad(raw, keyOrSettings, maybeSettings ? normalizeSettings(maybeSettings) : null);
}

/**
 * Analisa amostras coletadas em repouso (~2 s) e sugere calibração cirúrgica anti-drift:
 * centro compensado + zonas mortas X/Y independentes para cada analógico.
 * Aceita amostras em escala XInput (`-32768..32767`) ou normalizada (`-1..1`).
 */
export function suggestDriftCalibration(samples) {
  if (!Array.isArray(samples) || samples.length < 3) return null;
  const valid = samples.filter(s => s && typeof s === 'object' &&
    AXES.every(k => Number.isFinite(Number(s[k]))));
  if (valid.length < 3) return null;

  let maxAbs = 0;
  for (const s of valid) {
    for (const k of AXES) maxAbs = Math.max(maxAbs, Math.abs(Number(s[k])));
  }
  const normalizedInput = maxAbs <= 1.5;
  const toXInput = v => (normalizedInput ? Math.round(clamp(Number(v), -1, 1) * 32767) : Math.round(clamp(Number(v), -32768, 32767)));

  const xSamples = valid.map(s => ({
    lx: toXInput(s.lx),
    ly: toXInput(s.ly),
    rx: toXInput(s.rx),
    ry: toXInput(s.ry),
  }));

  const center = {};
  for (const k of AXES) {
    const avg = Math.round(xSamples.reduce((sum, s) => sum + s[k], 0) / xSamples.length);
    center[k] = clamp(avg, -8192, 8192);
  }

  // Mede jitter residual pós-centralização e desvio bruto para sugerir zona morta X/Y cirúrgica.
  const peakResidual = { lx: 0, ly: 0, rx: 0, ry: 0 };
  const peakRaw = { lx: 0, ly: 0, rx: 0, ry: 0 };
  for (const s of xSamples) {
    for (const k of AXES) {
      const residual = Math.abs(centeredAxis(s[k], center[k])) / 32767;
      peakResidual[k] = Math.max(peakResidual[k], residual);
      peakRaw[k] = Math.max(peakRaw[k], Math.abs(s[k]) / 32767);
    }
  }

  const pickDz = residual => round3(clamp(Math.ceil((residual + 0.03) * 100) / 100, 0.04, 0.45));
  const leftDeadzoneX = pickDz(peakResidual.lx);
  const leftDeadzoneY = pickDz(peakResidual.ly);
  const rightDeadzoneX = pickDz(peakResidual.rx);
  const rightDeadzoneY = pickDz(peakResidual.ry);

  const leftZone = Math.round(Math.max(leftDeadzoneX, leftDeadzoneY) * 100);
  const rightZone = Math.round(Math.max(rightDeadzoneX, rightDeadzoneY) * 100);

  return {
    center,
    leftZone,
    rightZone,
    leftDeadzoneX,
    leftDeadzoneY,
    rightDeadzoneX,
    rightDeadzoneY,
    leftOuter: 1,
    rightOuter: 1,
    driftPeak: {
      lx: round3(peakRaw.lx),
      ly: round3(peakRaw.ly),
      rx: round3(peakRaw.rx),
      ry: round3(peakRaw.ry),
    },
  };
}

/**
 * Desenha visualização 2D 16-bit comparando ponto bruto vs ponto calibrado + Zona Morta X/Y + Booster Outer.
 */
export function drawStickCalibrationPreview(canvas, rawStick, calStick, opts = {}) {
  if (!canvas?.getContext) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  const cx = Math.floor(w / 2);
  const cy = Math.floor(h / 2);
  const r = Math.min(cx, cy) - 10;

  const dzX = clamp(Number(opts.dzX) || 0, 0, 0.45);
  const dzY = clamp(Number(opts.dzY) || 0, 0, 0.45);
  const outer = clamp(Number(opts.outer) || 1, 0.65, 1.0);

  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = '#0c1329';
  ctx.fillRect(0, 0, w, h);

  // Moldura e eixos de referência
  ctx.strokeStyle = '#263460';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(cx, 6);
  ctx.lineTo(cx, h - 6);
  ctx.moveTo(6, cy);
  ctx.lineTo(w - 6, cy);
  ctx.stroke();

  // Círculo limite 100%
  ctx.strokeStyle = '#3d5191';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();

  // Círculo do Booster de Alcance (Outer)
  if (outer < 0.999) {
    ctx.save();
    ctx.setLineDash([4, 3]);
    ctx.strokeStyle = '#f5c84c';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(cx, cy, r * outer, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Área da Zona Morta X/Y
  ctx.fillStyle = 'rgba(255, 93, 115, 0.22)';
  ctx.strokeStyle = 'rgba(255, 93, 115, 0.78)';
  ctx.lineWidth = 1.5;
  if (Math.abs(dzX - dzY) < 1e-6) {
    ctx.beginPath();
    ctx.arc(cx, cy, r * dzX, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else {
    const dxPx = r * dzX;
    const dyPx = r * dzY;
    ctx.fillRect(cx - dxPx, cy - dyPx, dxPx * 2, dyPx * 2);
    ctx.strokeRect(cx - dxPx, cy - dyPx, dxPx * 2, dyPx * 2);
  }

  // Ponto bruto (vermelho/coral)
  const rawX = clamp((Number(rawStick?.x) || 0) / 32767, -1, 1);
  const rawY = clamp((Number(rawStick?.y) || 0) / 32767, -1, 1);
  const rxPx = cx + rawX * r;
  const ryPx = cy - rawY * r;
  ctx.strokeStyle = 'rgba(255, 110, 128, 0.55)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(rxPx, ryPx);
  ctx.stroke();
  ctx.fillStyle = '#ff6e80';
  ctx.fillRect(Math.round(rxPx - 3), Math.round(ryPx - 3), 6, 6);

  // Ponto calibrado (ciano brilhante 16-bit)
  const calX = clamp((Number(calStick?.x) || 0) / 32767, -1, 1);
  const calY = clamp((Number(calStick?.y) || 0) / 32767, -1, 1);
  const kxPx = cx + calX * r;
  const kyPx = cy - calY * r;
  ctx.strokeStyle = '#68e1fd';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(kxPx, kyPx);
  ctx.stroke();
  ctx.fillStyle = '#68e1fd';
  ctx.fillRect(Math.round(kxPx - 4), Math.round(kyPx - 4), 8, 8);
  ctx.strokeStyle = '#080b14';
  ctx.lineWidth = 1;
  ctx.strokeRect(Math.round(kxPx - 4), Math.round(kyPx - 4), 8, 8);

  if (opts.label) {
    ctx.fillStyle = '#f5c84c';
    ctx.font = 'bold 10px monospace';
    ctx.fillText(opts.label, 5, 12);
  }
}
