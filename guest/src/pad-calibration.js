import { sanitizeGamepadState } from './pad-mapping.js?v=148';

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
    run.result = {
      ...idleProfile,
      leftGain: gain(Math.min(...confirmed.slice(0, 4)), leftZone),
      rightGain: gain(Math.min(...confirmed.slice(4, 8)), rightZone),
      triggerGain: gain(Math.min(...confirmed.slice(8)), triggerZone),
    };
    run.phase = 'done';
  }
  return run;
}

export const controls = [
  ['leftZone', 'Zona morta · esquerdo', 0, 50, 10],
  ['leftGain', 'Sensibilidade · esquerdo', 25, 200, 100],
  ['rightZone', 'Zona morta · direito', 0, 50, 10],
  ['rightGain', 'Sensibilidade · direito', 25, 200, 100],
  ['triggerZone', 'Início de LT e RT', 0, 50, 5],
  ['triggerGain', 'Sensibilidade de LT e RT', 25, 200, 100],
];

export function normalizeSettings(value) {
  const profile = {};
  for (const [key, , min, max, fallback] of controls) {
    const number = value?.[key];
    profile[key] = Number.isFinite(number) ? Math.max(min, Math.min(max, Math.round(number))) : fallback;
  }
  const center = value?.center;
  const axes = ['lx', 'ly', 'rx', 'ry'];
  if (axes.every(k => Number.isInteger(center?.[k]) && Math.abs(center[k]) <= 8192)) {
    profile.center = Object.fromEntries(axes.map(k => [k, center[k]]));
  }
  return profile;
}

export function webPadKey(pad) {
  return `web:${pad.index}:${(pad.id || 'Gamepad').slice(0, 120)}`;
}

function response(value, zone, gain) {
  const fraction = Math.max(0, value - zone / 100) / (1 - zone / 100);
  return Math.min(1, fraction * gain / 100);
}

// Zona morta radial preserva a direção mesmo perto da diagonal.
function tuneStick(state, x, y, zone, gain) {
  const radius = Math.hypot(state[x], state[y]);
  if (!radius) return;
  const scale = response(radius / 32767, zone, gain) * 32767 / radius;
  state[x] = Math.round(state[x] * scale) || 0;
  state[y] = Math.round(state[y] * scale) || 0;
}

export function tunePad(raw, key, settings) {
  const state = sanitizeGamepadState(raw);
  if (settings) {
    if (settings.center) {
      for (const axis of ['lx', 'ly', 'rx', 'ry']) {
        state[axis] = centeredAxis(state[axis], settings.center[axis]);
      }
    }
    tuneStick(state, 'lx', 'ly', settings.leftZone, settings.leftGain);
    tuneStick(state, 'rx', 'ry', settings.rightZone, settings.rightGain);
    state.lt = Math.round(255 * response(state.lt / 255, settings.triggerZone, settings.triggerGain));
    state.rt = Math.round(255 * response(state.rt / 255, settings.triggerZone, settings.triggerGain));
  } else if (key?.startsWith('web:')) {
    // Preserva os limites do cliente anterior para controles sem perfil.
    for (const axis of ['lx', 'ly', 'rx', 'ry']) if (Math.abs(state[axis]) < 4915) state[axis] = 0;
    if (state.lt <= 20) state.lt = 0;
    if (state.rt <= 20) state.rt = 0;
  }
  return state;
}
