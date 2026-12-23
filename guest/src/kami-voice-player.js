// Diretora da voz da Kami. O relógio da fala é local e independe do desbloqueio do áudio.
import { renderWorld } from './kami_world_assets.js?v=194';

const STEP = 60;
const EXPRESSIONS = {
  animada: ['neutral', 302], rindo: ['laughing', 352], chocada: ['shocked', 385],
  desconfiada: ['thinking', 238], aplaudindo: ['celebrating', 334], terror: ['dark', 169],
};
const MOUTHS = ['closed', 'half', 'open', 'wide'];
const LIPS = [
  ['.........', '.##...##.', '...###...', '.........', '.........'],
  ['.........', '.#######.', '..#ttt#..', '...###...', '.........'],
  ['..#####..', '.#wwwww#.', '.#ddddd#.', '..#ttt#..', '...###...'],
  ['#########', '#wwwwwww#', '.#ddddd#.', '.#ttttt#.', '..#####..'],
];
const REACTION = {
  shocked: [
    ['.........', '.........', '...###...', '.........', '.........'],
    ['.........', '...###...', '...#d#...', '...###...', '.........'],
    ['...###...', '..#ddd#..', '..#ddd#..', '..#ttt#..', '...###...'],
    ['..#####..', '.#ddddd#.', '.#ddddd#.', '.#dtttd#.', '..#####..'],
  ],
  thinking: [['.........', '...###...', '..#...#..', '.........', '.........']],
  dark: [
    ['.......#.', '.##...#..', '...###...', '.........', '.........'],
    LIPS[1],
    ['..#####..', '.#wwwww#.', '.#wdddw#.', '..#ttt#..', '...###...'],
    ['#########', '#wwwwwww#', '.#wdddw#.', '.#dtttd#.', '..#####..'],
  ],
};
const TONES = {
  '.': [255,208,168,255], '#': [36,20,56,255], w: [255,244,220,255],
  d: [112,42,79,255], t: [252,125,150,255],
};

// A mão da Kami pensativa começa uma linha antes. Não redesenhar olhos, microfone ou adereços.
export function renderKamiVoiceFrame(emotion, mouth) {
  const [expression] = EXPRESSIONS[emotion];
  const frame = renderWorld({ kind: 'kami', expression, frame: 0 });
  const top = expression === 'thinking' ? 30 : 31;
  const pixels = REACTION[expression]?.[mouth] ?? LIPS[mouth];
  pixels.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      frame.data.set(TONES[row[x]], 4 * ((top + y) * frame.w + 19 + x));
    }
  });
  return frame;
}

function createPortrait(element) {
  if (!element) return () => {};
  const canvas = element.ownerDocument.createElement('canvas');
  canvas.width = canvas.height = 48;
  canvas.style.cssText = 'width:100%;height:100%;image-rendering:pixelated;display:block';
  canvas.setAttribute('aria-hidden', 'true');
  element.replaceChildren(canvas);
  const brush = canvas.getContext('2d');
  const frames = new Map();
  return (emotion, mouth) => {
    if (element.dataset.emotion === emotion && element.dataset.mouth === MOUTHS[mouth]) return;
    element.dataset.emotion = emotion;
    element.dataset.mouth = MOUTHS[mouth];
    if (!brush) return;
    const key = emotion + mouth;
    if (!frames.has(key)) {
      const image = brush.createImageData(48, 48);
      image.data.set(renderKamiVoiceFrame(emotion, mouth).data);
      frames.set(key, image);
    }
    brush.putImageData(frames.get(key), 0, 0);
  };
}

// A mesma duração por sinal de pontuação de kami_voice/clip.rs. Na pausa, a legenda
// aguarda a próxima palavra. Para gravações, o envelope vem da amplitude do áudio.
function planCaption(cue, letters) {
  const retro = cue.kind === 'retro' || cue.kind === 'mute';
  const positions = [];
  letters.forEach((letter, i) => {
    const ticks = !retro ? 1 : '.?!…'.includes(letter) ? 4 : ',;:'.includes(letter) ? 2 : 1;
    for (let n = 0; n < ticks; n++) positions.push(i);
  });
  if (retro) positions.push(letters.length - 1);
  return Array.from(cue.envelope, (_, frame) => positions[Math.floor(frame * positions.length / cue.envelope.length)]);
}

// Um único AudioBuffer por fala. Os dois timbres e o ritmo silábico são iguais em todos os clientes.
function synthesize(context, cue, letters, positions) {
  const rate = 16000;
  const buffer = context.createBuffer(1, cue.durationMs * 16, rate);
  const samples = buffer.getChannelData(0);
  const base = EXPRESSIONS[cue.emotion][1] * cue.pitch / 100;
  for (let frame = 0; frame < cue.envelope.length; frame++) {
    const energy = Number(cue.envelope[frame]);
    if (!energy) continue;
    const first = frame * STEP * 16;
    const length = Math.min(samples.length - first, STEP * 16);
    const index = positions[frame];
    const next = letters.slice(index, index + 6).join('').search(/[!?.,;:]/);
    const mark = next < 0 ? '' : letters[index + next];
    const near = next < 0 ? 0 : 1 - next / 6;
    const inflection = mark === '!' ? 5 * near : mark === '?' ? 7 * near * near - 2 * near : -3 * near;
    const color = letters[index].codePointAt(0) % 7 - 3;
    const step = cue.emotion === 'terror' ? -8 * first / samples.length
      : cue.emotion === 'rindo' ? 3 * (frame % 2) : 0;
    const hz = base * Math.pow(2, (color + inflection + step) / 12);
    for (let i = 0; i < length; i++) {
      const phase = (i * hz / rate) % 1;
      const triangle = 1 - 4 * Math.abs(phase - .5);
      const pulse = phase < .5 ? -1 : 1;
      const fade = Math.min(1, i / 48, (length - i) / 90);
      samples[first + i] = fade * (.045 + energy * .046) * (triangle * .72 + pulse * .28);
    }
  }
  return buffer;
}

function ramp(node, level, when, seconds) {
  const param = node.gain;
  const now = node.context.currentTime;
  if (param.cancelAndHoldAtTime) param.cancelAndHoldAtTime(now);
  else {
    const current = param.value;
    param.cancelScheduledValues(now);
    param.setValueAtTime(current, now);
  }
  if (when > now) param.setValueAtTime(param.value, when);
  param.linearRampToValueAtTime(level, when + seconds);
}

function valid(cue) {
  return cue && typeof cue.text === 'string' && cue.text.trim() && Array.from(cue.text).length <= 180
    && typeof cue.speechId === 'string' && /^[a-f0-9]{32}$/.test(cue.speechId)
    && Object.hasOwn(EXPRESSIONS, cue.emotion) && ['neural','studio','retro','mute'].includes(cue.kind)
    && Number.isInteger(cue.durationMs) && cue.durationMs >= 300 && cue.durationMs <= 12000
    && Number.isFinite(cue.pitch) && cue.pitch >= 75 && cue.pitch <= 130
    && typeof cue.envelope === 'string' && cue.envelope.length === Math.ceil(cue.durationMs / STEP)
    && /^[0-3]+$/.test(cue.envelope) && typeof cue.audio === 'string' && cue.audio.length <= 49152;
}

export function createKamiVoicePlayer({
  portrait, caption, musicGain = null, context = musicGain?.context ?? null,
  isQuiet = () => false, hasStream = () => false, isHost = () => false,
  now = () => performance.now(), schedule = setTimeout, cancel = clearTimeout,
} = {}) {
  const draw = createPortrait(portrait);
  let ownsContext = !context;
  let volume = 1, muted = false, destroyed = false;
  let active = null, musicLevel = null, restoringUntil = 0, jingle = null, output = null;
  const quiet = () => isQuiet() || (!isHost() && hasStream());
  const audible = (track) => track.cue.kind !== 'mute' && !muted && volume > 0 && !quiet();
  const say = (text) => { if (caption && caption.textContent !== text) caption.textContent = text; };
  draw('animada', 0);

  function unlock(shared = null) {
    if (destroyed) return null;
    try {
      if (context?.state === 'closed') {
        output?.disconnect();
        output = context = null;
      }
      // A sala já desbloqueia o Web Audio ao entrar. Nunca fechar o mixer emprestado.
      if (!context && shared && shared.state !== 'closed') {
        context = shared;
        ownsContext = false;
      }
      if (!context) {
        ownsContext = true;
        const Audio = globalThis.AudioContext ?? globalThis.webkitAudioContext;
        if (!Audio) return null;
        context = new Audio({ latencyHint: 'interactive' });
      }
      if (!output) {
        output = context.createGain();
        output.gain.value = volume;
        output.connect(context.destination);
      }
      if (context.state === 'suspended' || context.state === 'interrupted') {
        context.resume().then(refresh, () => {});
      } else refresh();
      return context;
    } catch { return null; } // A legenda continua se o aparelho bloquear o Web Audio.
  }

  function duck(when) {
    if (!musicGain) return;
    // Uma segunda fala na rampa de retorno mantém o ganho original da trilha.
    if (musicLevel === null || musicGain.context.currentTime >= restoringUntil) {
      musicLevel = musicGain.gain.value;
    }
    restoringUntil = 0;
    ramp(musicGain, musicLevel * .32, when, .045);
  }
  function restore() {
    if (musicLevel !== null && !restoringUntil) {
      restoringUntil = musicGain.context.currentTime + .16;
      ramp(musicGain, musicLevel, musicGain.context.currentTime, .16);
    }
  }
  function setMusicGain(node) {
    if (destroyed || node === musicGain) return;
    restore();
    musicGain = node;
    musicLevel = null;
    restoringUntil = 0;
    if (node && active?.source) duck(node.context.currentTime);
  }
  function cut(track) {
    if (track.source) {
      track.source.stop();
      track.source.disconnect();
      track.source = null;
    }
    restore();
  }
  function stopChime() {
    if (!jingle) return;
    jingle.stop();
    jingle.disconnect();
    jingle = null;
  }
  // Os efeitos compartilham o volume da Kami. O botão de mudo vale só para a fala.
  const canChime = () => !destroyed && output && volume > 0 && !quiet() && context.state === 'running';
  function chime() {
    if (!canChime()) { stopChime(); return false; }
    stopChime();
    const buffer = context.createBuffer(1, 4800, 16000);
    const notes = [523.25, 659.25, 783.99];
    const samples = buffer.getChannelData(0);
    for (let i = 0; i < samples.length; i++) {
      const t = (i % 1600) / 1600;
      samples[i] = Math.sin(2 * Math.PI * notes[Math.floor(i / 1600)] * t * .1)
        * .13 * Math.min(t * 20, 1 - t);
    }
    const source = jingle = context.createBufferSource();
    source.buffer = buffer;
    source.connect(output);
    source.onended = () => {
      source.disconnect();
      if (source === jingle) jingle = null;
    };
    source.start();
    return true;
  }

  function refresh() {
    if (destroyed) return;
    if (jingle && !canChime()) stopChime();
    const track = active;
    if (!track) return;
    const { cue, at } = track;
    if (!audible(track) || !output || context.state !== 'running') return cut(track);
    if (track.source || now() >= at + cue.durationMs) return;
    // Nunca atrasar a legenda ou tocar uma decodificação de uma fala antiga.
    if (!track.buffer && cue.audio && cue.kind !== 'retro' && !track.decoding) {
      track.decoding = true;
      try {
        const bytes = Uint8Array.from(atob(cue.audio), c => c.charCodeAt(0));
        context.decodeAudioData(bytes.buffer).then(buffer => {
          if (active !== track || track.buffer) return;
          if (Math.abs(buffer.duration * 1000 - cue.durationMs) <= 180) track.buffer = buffer;
          else track.failed = true;
          refresh();
        }, () => {
          if (active === track && !track.buffer) { track.failed = true; refresh(); }
        });
      } catch { track.failed = true; }
    }
    if (track.decoding && !track.failed && !track.buffer && now() < at + 120) return;
    track.buffer ??= synthesize(context, cue, track.letters, track.positions);
    const elapsed = now() - at;
    const start = context.currentTime + Math.max(0, -elapsed / 1000);
    const offset = Math.max(0, elapsed / 1000);
    if (elapsed >= cue.durationMs || offset >= track.buffer.duration) return;
    const source = track.source = context.createBufferSource();
    source.buffer = track.buffer;
    source.connect(output);
    source.start(start, offset, cue.durationMs / 1000 - offset);
    duck(start);
  }

  function tick(track) {
    if (active !== track) return;
    const { cue, at, letters } = track;
    const elapsed = now() - at;
    if (elapsed >= cue.durationMs) {
      active = null;
      cut(track);
      say(cue.text);
      draw(cue.emotion, 0);
      return;
    }
    const position = Math.floor(elapsed / STEP);
    if (position >= 0) {
      draw(cue.emotion, Number(cue.envelope[position]));
      say(letters.slice(0, track.positions[position] + 1).join(''));
    }
    refresh();
    const next = Math.min(cue.durationMs, Math.max(0, position + 1) * STEP);
    track.timer = schedule(() => tick(track), Math.max(1, at + next - now()));
  }

  function stop() {
    if (!active) { say(''); return; }
    const track = active;
    active = null;
    cancel(track.timer);
    cut(track);
    draw(track.cue.emotion, 0);
    say('');
  }
  function play(cue, at = now()) {
    if (destroyed || !valid(cue) || !Number.isFinite(at) || at + cue.durationMs <= now()) return false;
    stop();
    const letters = Array.from(cue.text);
    active = { cue, at, letters, positions: planCaption(cue, letters) };
    tick(active);
    return true;
  }
  function setVolume(value) {
    if (!Number.isFinite(value)) return;
    volume = Math.max(0, Math.min(1, value));
    if (output) output.gain.value = volume;
    refresh();
  }
  function destroy() {
    if (destroyed) return;
    destroyed = true;
    stop();
    stopChime();
    output?.disconnect();
    if (ownsContext && context) context.close().catch(() => {});
  }
  return {
    unlock, play, setVolume, setMusicGain, chime, stopChime, refresh, stop, destroy,
    setMuted(value) { muted = Boolean(value); refresh(); },
  };
}
