// KamiHub Desktop — Chat com Voz Retrô (Web Speech API / TTS Opcional)
// Desligado por padrão (opt-in), fila anti-flood limitada a 3 mensagens,
// sanitização de URLs + truncamento em 160 chars, respeito absoluto à Surdez e ducking durante voz.

export const TTS_MAX_QUEUE = 3;
export const TTS_MAX_CHARS = 160;
export const TTS_STORAGE_KEY = 'kamihub-retro-tts-v1';
export const TTS_SPEAKING_WATCHDOG_MS = 1200;
export const TTS_SPEAKING_POLL_MS = 200;
export const TTS_DUCK_FACTOR = 0.25;

const URL_REGEX = /(?:https?:\/\/|www\.)\S+/gi;
const ONLY_URLS_REGEX = /^(?:\s*(?:https?:\/\/|www\.)\S+\s*)+$/i;

const DEFAULT_CONFIG = Object.freeze({
  voiceURI: '',
  volume: 0.85,
  rate: 1.05,
  ignoreSelf: true,
});

function clampNumber(val, min, max, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function stripControlChars(str) {
  return String(str ?? '').replace(/[\u0000-\u001F\u007F]/g, ' ');
}

/**
 * Sanitiza texto de chat para síntese de voz:
 * - Remove caracteres de controle
 * - Se a mensagem contiver apenas URL(s), retorna `"enviou um link"`
 * - Substitui URLs (`http://`, `https://`, `www.`) por `"link"`
 * - Colapsa espaços e trunca estritamente em `160` caracteres.
 */
export function sanitizeTtsText(raw) {
  if (typeof raw !== 'string') return '';
  const cleaned = stripControlChars(raw).trim();
  if (!cleaned) return '';

  if (ONLY_URLS_REGEX.test(cleaned)) {
    return 'enviou um link';
  }

  let normalized = cleaned
    .replace(URL_REGEX, 'link')
    .replace(/\s+/g, ' ')
    .trim();

  if (!normalized) return '';
  if (normalized.length > TTS_MAX_CHARS) {
    normalized = normalized.slice(0, TTS_MAX_CHARS).trimEnd();
  }
  return normalized;
}

function sanitizeAuthor(raw) {
  const clean = stripControlChars(raw).replace(/\s+/g, ' ').trim();
  return clean.slice(0, 24);
}

function readStoredConfig(storageImpl) {
  if (!storageImpl || typeof storageImpl.getItem !== 'function') {
    return { ...DEFAULT_CONFIG };
  }
  try {
    const raw = storageImpl.getItem(TTS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_CONFIG };
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return { ...DEFAULT_CONFIG };
    return {
      voiceURI: typeof parsed.voiceURI === 'string' ? parsed.voiceURI.slice(0, 128) : DEFAULT_CONFIG.voiceURI,
      volume: clampNumber(parsed.volume, 0, 1, DEFAULT_CONFIG.volume),
      rate: clampNumber(parsed.rate, 0.8, 1.5, DEFAULT_CONFIG.rate),
      ignoreSelf: typeof parsed.ignoreSelf === 'boolean' ? parsed.ignoreSelf : DEFAULT_CONFIG.ignoreSelf,
    };
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

function writeStoredConfig(storageImpl, cfg) {
  if (!storageImpl || typeof storageImpl.setItem !== 'function') return;
  try {
    storageImpl.setItem(TTS_STORAGE_KEY, JSON.stringify(cfg));
  } catch {
    // ignora quota/modo privado
  }
}

/**
 * Cria controlador do Chat com Voz Retrô (opt-in, desligado por padrão).
 */
export function createRetroTts({
  isDeafened = null,
  isAnyoneSpeaking = null,
  synth = null,
  UtteranceCtor = null,
  storage = null,
  speakingWaitMs = TTS_SPEAKING_WATCHDOG_MS,
  speakingPollMs = TTS_SPEAKING_POLL_MS,
  utteranceTimeoutMs = 15000,
} = {}) {
  const synthImpl =
    synth || (typeof globalThis !== 'undefined' ? globalThis.speechSynthesis || null : null);
  const UtteranceImpl =
    UtteranceCtor ||
    (typeof globalThis !== 'undefined' ? globalThis.SpeechSynthesisUtterance || null : null);
  const storageImpl =
    storage || (typeof globalThis !== 'undefined' ? globalThis.localStorage || null : null);

  let enabled = false; // SEMPRE desligado por padrão!
  let deafened = Boolean(typeof isDeafened === 'function' ? isDeafened() : false);
  let config = readStoredConfig(storageImpl);

  const queue = [];
  let speaking = false;
  let speakingWaitTimer = null;
  let speakingWaitStartedAt = 0;
  let utteranceWatchdog = null;
  let activeUtterance = null;
  let droppedCount = 0;
  let spokenCount = 0;
  let destroyed = false;

  function checkDeafened() {
    if (typeof isDeafened === 'function') {
      deafened = Boolean(isDeafened());
    }
    return deafened;
  }

  function clearWaitTimer() {
    if (speakingWaitTimer) {
      clearTimeout(speakingWaitTimer);
      speakingWaitTimer = null;
    }
    speakingWaitStartedAt = 0;
  }

  function clearUtteranceWatchdog() {
    if (utteranceWatchdog) {
      clearTimeout(utteranceWatchdog);
      utteranceWatchdog = null;
    }
  }

  function listVoices() {
    if (!synthImpl || typeof synthImpl.getVoices !== 'function') return [];
    const voices = synthImpl.getVoices() || [];
    return [...voices].sort((a, b) => {
      const aLang = String(a?.lang || '').toLowerCase();
      const bLang = String(b?.lang || '').toLowerCase();
      const aScore = aLang === 'pt-br' ? 0 : aLang.startsWith('pt') ? 1 : 2;
      const bScore = bLang === 'pt-br' ? 0 : bLang.startsWith('pt') ? 1 : 2;
      if (aScore !== bScore) return aScore - bScore;
      return String(a?.name || '').localeCompare(String(b?.name || ''));
    });
  }

  function resolvePreferredVoice() {
    const voices = listVoices();
    if (!voices.length) return null;
    if (config.voiceURI) {
      const exact = voices.find((v) => v?.voiceURI === config.voiceURI || v?.name === config.voiceURI);
      if (exact) return exact;
    }
    const ptBr = voices.find((v) => String(v?.lang || '').toLowerCase().startsWith('pt'));
    return ptBr || voices[0] || null;
  }

  function cancel() {
    // O sintetizador é global. Um narrador ocioso não deve cortar a voz do chat.
    const ownedSpeech = activeUtterance !== null;
    clearWaitTimer();
    clearUtteranceWatchdog();
    queue.length = 0;
    speaking = false;
    activeUtterance = null;
    if (ownedSpeech && synthImpl && typeof synthImpl.cancel === 'function') {
      try {
        synthImpl.cancel();
      } catch {
        // ignora erro de Web Speech
      }
    }
  }

  function speakItemNow(item, ducked) {
    if (destroyed || !synthImpl || !UtteranceImpl) {
      speaking = false;
      return false;
    }
    if (checkDeafened()) {
      cancel();
      return false;
    }

    const utt = new UtteranceImpl(item.spoken);
    utt.lang = 'pt-BR';
    utt.rate = clampNumber(config.rate, 0.8, 1.5, DEFAULT_CONFIG.rate);
    const baseVol = clampNumber(config.volume, 0, 1, DEFAULT_CONFIG.volume);
    utt.volume = ducked ? Math.max(0, Math.min(1, baseVol * TTS_DUCK_FACTOR)) : baseVol;

    const voice = resolvePreferredVoice();
    if (voice) {
      utt.voice = voice;
    }

    speaking = true;
    activeUtterance = utt;

    const finish = () => {
      if (activeUtterance !== utt) return;
      clearUtteranceWatchdog();
      activeUtterance = null;
      speaking = false;
      spokenCount += 1;
      pumpQueue();
    };

    utt.onend = finish;
    utt.onerror = finish;

    clearUtteranceWatchdog();
    if (utteranceTimeoutMs > 0) {
      utteranceWatchdog = setTimeout(finish, utteranceTimeoutMs);
    }

    try {
      synthImpl.speak(utt);
      return true;
    } catch {
      finish();
      return false;
    }
  }

  function pumpQueue() {
    if (destroyed || speaking || queue.length === 0) return;
    if (!enabled && !queue[0]?.isTest) {
      queue.length = 0;
      return;
    }
    if (checkDeafened()) {
      cancel();
      return;
    }
    if (!synthImpl || !UtteranceImpl) {
      queue.length = 0;
      return;
    }

    const someoneTalking =
      typeof isAnyoneSpeaking === 'function' ? Boolean(isAnyoneSpeaking()) : false;

    if (someoneTalking && !queue[0]?.isTest) {
      const now = Date.now();
      if (speakingWaitMs <= 0) {
        // Ducking imediato
        clearWaitTimer();
        const next = queue.shift();
        if (next) speakItemNow(next, true);
        return;
      }
      if (!speakingWaitStartedAt) {
        speakingWaitStartedAt = now;
      }
      const waited = now - speakingWaitStartedAt;
      if (waited < speakingWaitMs) {
        if (!speakingWaitTimer) {
          const delay = Math.min(speakingPollMs, Math.max(10, speakingWaitMs - waited));
          speakingWaitTimer = setTimeout(() => {
            speakingWaitTimer = null;
            pumpQueue();
          }, delay);
        }
        return;
      }
      // Watchdog atingido: não trava a fila — fala com ducking (25% do volume).
      clearWaitTimer();
      const next = queue.shift();
      if (next) speakItemNow(next, true);
      return;
    }

    clearWaitTimer();
    const next = queue.shift();
    if (next) {
      speakItemNow(next, someoneTalking);
    }
  }

  function setEnabled(nextEnabled) {
    enabled = Boolean(nextEnabled);
    if (!enabled) {
      cancel();
    }
    return enabled;
  }

  function setDeafened(nextDeafened) {
    deafened = Boolean(nextDeafened);
    if (deafened) {
      cancel();
    }
    return deafened;
  }

  function setConfig(patch = {}) {
    if (!patch || typeof patch !== 'object') return getConfig();
    const next = { ...config };
    if (typeof patch.voiceURI === 'string') {
      next.voiceURI = patch.voiceURI.slice(0, 128);
    }
    if (patch.volume !== undefined) {
      next.volume = clampNumber(patch.volume, 0, 1, next.volume);
    }
    if (patch.rate !== undefined) {
      next.rate = clampNumber(patch.rate, 0.8, 1.5, next.rate);
    }
    if (typeof patch.ignoreSelf === 'boolean') {
      next.ignoreSelf = patch.ignoreSelf;
    }
    config = next;
    writeStoredConfig(storageImpl, config);
    return getConfig();
  }

  function getConfig() {
    return { ...config };
  }

  function enqueue({ author = '', text = '', kind = 'chat', isSelf = false } = {}) {
    if (destroyed) {
      return { queued: false, reason: 'destroyed' };
    }
    if (!enabled) {
      return { queued: false, reason: 'disabled' };
    }
    if (checkDeafened()) {
      cancel();
      return { queued: false, reason: 'deafened' };
    }
    if (kind && kind !== 'chat') {
      return { queued: false, reason: 'ignored_kind' };
    }
    if (isSelf && config.ignoreSelf) {
      return { queued: false, reason: 'ignored_self' };
    }

    const cleanText = sanitizeTtsText(text);
    if (!cleanText) {
      return { queued: false, reason: 'empty' };
    }

    const cleanAuthor = sanitizeAuthor(author);
    const spoken = cleanAuthor ? `${cleanAuthor} disse: ${cleanText}` : cleanText;

    // Anti-flood: mantém estritamente `queue.length <= TTS_MAX_QUEUE` descartando as mais antigas.
    while (queue.length >= TTS_MAX_QUEUE) {
      queue.shift();
      droppedCount += 1;
    }

    queue.push({
      author: cleanAuthor,
      text: cleanText,
      spoken,
      isTest: false,
    });

    pumpQueue();
    return {
      queued: true,
      queueLength: queue.length,
      text: cleanText,
      spoken,
    };
  }

  function speakTest() {
    if (destroyed) return { ok: false, reason: 'destroyed' };
    if (checkDeafened()) {
      cancel();
      return { ok: false, reason: 'deafened' };
    }
    if (!synthImpl || !UtteranceImpl) {
      return { ok: false, reason: 'unsupported' };
    }
    cancel();
    queue.push({
      author: '',
      text: 'Teste de voz retrô do KamiHub!',
      spoken: 'Teste de voz retrô do KamiHub!',
      isTest: true,
    });
    pumpQueue();
    return { ok: true };
  }

  function getState() {
    return {
      enabled,
      deafened: checkDeafened(),
      speaking,
      queueLength: queue.length,
      maxQueue: TTS_MAX_QUEUE,
      droppedCount,
      spokenCount,
      supported: Boolean(synthImpl && UtteranceImpl),
      config: getConfig(),
    };
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    enabled = false;
    cancel();
  }

  return {
    setEnabled,
    setDeafened,
    setConfig,
    getConfig,
    listVoices,
    enqueue,
    speakTest,
    cancel,
    getState,
    destroy,
  };
}
