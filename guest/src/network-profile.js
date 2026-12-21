// Perfil Automático de Rede & Troca Suave Wi-Fi ↔ 4G/5G (KamiHub v1.7.0 / Android v1.3.0).
// Opera igualmente no navegador (Network Information API) e no Android APK (sinais nativos
// net|... e handover|...), além de rodar com segurança em Node `--test`.

const DEFAULT_STORAGE_KEY = 'kh.network.profile.1';
const VALID_MODES = new Set(['auto', 'max', 'eco']);
const SLOW_EFFECTIVE_TYPES = new Set(['slow-2g', '2g', '3g']);

function normalizeTransport(raw) {
  if (typeof raw !== 'string') return 'other';
  const value = raw.trim().toLowerCase();
  if (value === 'wifi' || value === 'wlan') return 'wifi';
  if (value === 'cellular' || value === 'mobile' || value === '4g' || value === '5g' || value === '3g' || value === '2g') {
    return 'cellular';
  }
  return 'other';
}

function normalizeMode(raw) {
  if (typeof raw !== 'string') return 'auto';
  const value = raw.trim().toLowerCase();
  return VALID_MODES.has(value) ? value : 'auto';
}

function readStoredMode(storageKey) {
  try {
    if (typeof localStorage === 'undefined') return 'auto';
    return normalizeMode(localStorage.getItem(storageKey));
  } catch {
    return 'auto';
  }
}

function writeStoredMode(storageKey, mode) {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(storageKey, mode);
  } catch {
    /* armazenamento indisponível */
  }
}

function readWebConnection() {
  if (typeof navigator === 'undefined') return null;
  return navigator.connection || navigator.mozConnection || navigator.webkitConnection || null;
}

/**
 * Classifica a interface de rede atual e recomenda perfil de quadros/economia.
 * @param {{ transport?: string, metered?: boolean, saveData?: boolean, effectiveType?: string }} [input]
 * @returns {{ kind: 'wifi'|'cellular'|'other', metered: boolean, recommendedMode: 'max'|'cellular-eco', targetFps: 60|30, label: string }}
 */
export function classifyNetwork(input = {}) {
  const src = input && typeof input === 'object' ? input : {};
  const kind = normalizeTransport(src.transport);
  const saveData = Boolean(src.saveData);
  const effectiveType = typeof src.effectiveType === 'string' ? src.effectiveType.trim().toLowerCase() : '';
  const hasExplicitMetered = typeof src.metered === 'boolean';
  const metered = hasExplicitMetered
    ? Boolean(src.metered || saveData)
    : Boolean(saveData || kind === 'cellular');

  const slowLink = SLOW_EFFECTIVE_TYPES.has(effectiveType);
  const eco = kind === 'cellular' || metered || saveData || slowLink;
  const recommendedMode = eco ? 'cellular-eco' : 'max';
  const targetFps = eco ? 30 : 60;

  let label;
  if (kind === 'cellular') {
    label = 'Dados móveis (4G/5G) · Economia (30 FPS)';
  } else if (kind === 'wifi') {
    label = eco ? 'Wi-Fi limitado · Economia (30 FPS)' : 'Wi-Fi · Máximo (60 FPS)';
  } else {
    label = eco ? 'Rede econômica · 30 FPS' : 'Rede padrão · Máximo (60 FPS)';
  }

  return { kind, metered, recommendedMode, targetFps, label };
}

/**
 * Controlador reativo do perfil de rede (Auto / Máximo / Economia) com suporte a
 * handover Wi-Fi ↔ 4G/5G tanto pela Web API quanto pela ponte nativa do Android APK.
 */
export function createNetworkProfileController({
  storageKey = DEFAULT_STORAGE_KEY,
  onApply = null,
  onHandover = null,
  notify = null,
} = {}) {
  const key = typeof storageKey === 'string' && storageKey.trim() ? storageKey.trim() : DEFAULT_STORAGE_KEY;
  const applyFn = typeof onApply === 'function' ? onApply : null;
  const handoverFn = typeof onHandover === 'function' ? onHandover : null;
  const notifyFn = typeof notify === 'function' ? notify : null;

  let mode = readStoredMode(key);
  let hasNativeNet = false;
  let lastLiveKind = null;
  let lastAppliedSig = '';
  let wasOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
  let destroyed = false;

  const conn = readWebConnection();
  let rawSignal = {
    transport: typeof conn?.type === 'string' ? conn.type : '',
    metered: undefined,
    saveData: Boolean(conn?.saveData),
    effectiveType: typeof conn?.effectiveType === 'string' ? conn.effectiveType : '',
  };

  const initialKind = normalizeTransport(rawSignal.transport);
  if (initialKind === 'wifi' || initialKind === 'cellular') {
    lastLiveKind = initialKind;
  }

  function buildProfile() {
    const info = classifyNetwork(rawSignal);
    const eco = mode === 'eco' ? true : mode === 'max' ? false : info.recommendedMode === 'cellular-eco';
    const targetFps = eco ? 30 : 60;
    const pauseDecor = eco;
    const bitrateHint = eco ? 'eco' : 'max';
    const netName = info.kind === 'cellular' ? '4G/5G' : info.kind === 'wifi' ? 'Wi-Fi' : 'Rede';
    const label = mode === 'max'
      ? `${netName} · Máximo forçado (60 FPS)`
      : mode === 'eco'
        ? `${netName} · Economia forçada (30 FPS)`
        : info.label;

    return {
      mode,
      kind: info.kind,
      metered: info.metered,
      targetFps,
      pauseDecor,
      bitrateHint,
      recommendedMode: info.recommendedMode,
      label,
    };
  }

  function applyIfChanged(force = false) {
    if (destroyed) return buildProfile();
    const profile = buildProfile();
    const sig = [
      profile.mode,
      profile.kind,
      profile.metered ? '1' : '0',
      profile.targetFps,
      profile.pauseDecor ? '1' : '0',
      profile.bitrateHint,
    ].join('|');

    if (force || sig !== lastAppliedSig) {
      lastAppliedSig = sig;
      applyFn?.(profile);
    }
    return profile;
  }

  function triggerHandover(kind, profile) {
    handoverFn?.(kind);
    if (!notifyFn) return;
    if (kind === 'cellular') {
      notifyFn(
        profile.mode === 'auto'
          ? '📶 Rede mudou para 4G/5G · Economia (30 FPS) ativada — reconectando…'
          : '📶 Rede mudou para 4G/5G — reconectando sala suavemente…',
      );
    } else if (kind === 'wifi') {
      notifyFn(
        profile.mode === 'auto'
          ? '📡 Rede mudou para Wi-Fi · Máximo (60 FPS) ativado — reconectando…'
          : '📡 Rede mudou para Wi-Fi — reconectando sala suavemente…',
      );
    } else {
      notifyFn('🔄 Interface de rede alterada — reconectando sala suavemente…');
    }
  }

  function onNativeNet(kind, metered, isHandover = false) {
    if (destroyed) return buildProfile();
    const meteredBool = metered === true || metered === '1' || metered === 1;
    const prevKind = lastLiveKind;
    const normalized = normalizeTransport(kind);
    const nextLive = normalized === 'wifi' || normalized === 'cellular' ? normalized : null;

    rawSignal = {
      ...rawSignal,
      transport: typeof kind === 'string' ? kind : 'other',
      metered: meteredBool,
    };
    hasNativeNet = true;

    const crossed = Boolean(prevKind && nextLive && prevKind !== nextLive);
    const realHandover = Boolean(crossed || (isHandover && nextLive && (!prevKind || prevKind !== nextLive)));
    if (nextLive) lastLiveKind = nextLive;

    const profile = applyIfChanged(false);
    if (realHandover) {
      triggerHandover(profile.kind, profile);
    }
    return profile;
  }

  function syncFromWebConnection(fromOnlineEvent = false) {
    if (destroyed) return buildProfile();
    const liveConn = readWebConnection();
    const prevKind = lastLiveKind;

    if (liveConn) {
      const nextSignal = {
        ...rawSignal,
        saveData: Boolean(liveConn.saveData),
        effectiveType: typeof liveConn.effectiveType === 'string' ? liveConn.effectiveType : rawSignal.effectiveType,
      };
      if (!hasNativeNet && typeof liveConn.type === 'string' && liveConn.type) {
        nextSignal.transport = liveConn.type;
        nextSignal.metered = liveConn.saveData ? true : undefined;
      }
      rawSignal = nextSignal;
    }

    const normalized = normalizeTransport(rawSignal.transport);
    const nextLive = normalized === 'wifi' || normalized === 'cellular' ? normalized : null;
    const crossed = !hasNativeNet && Boolean(prevKind && nextLive && prevKind !== nextLive);
    if (nextLive && !hasNativeNet) lastLiveKind = nextLive;

    const profile = applyIfChanged(false);
    if (crossed) {
      triggerHandover(profile.kind, profile);
    } else if (fromOnlineEvent && wasOffline) {
      wasOffline = false;
      handoverFn?.(profile.kind);
      notifyFn?.('🔄 Conexão restabelecida — reconectando sala suavemente…');
    }
    return profile;
  }

  function handleWebChange() {
    syncFromWebConnection(false);
  }

  function handleOnline() {
    syncFromWebConnection(true);
  }

  function handleOffline() {
    wasOffline = true;
  }

  conn?.addEventListener?.('change', handleWebChange);
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
  }

  // Aplica o estado inicial imediatamente para alinhar HUD/FPS desde o boot.
  applyIfChanged(true);

  return {
    getMode() {
      return mode;
    },
    setMode(nextMode) {
      const clean = normalizeMode(nextMode);
      mode = clean;
      writeStoredMode(key, mode);
      const profile = applyIfChanged(false);
      if (notifyFn) {
        if (mode === 'auto') notifyFn(`📶 Perfil de rede: Automático (${profile.targetFps} FPS).`);
        else if (mode === 'max') notifyFn('⚡ Perfil de rede: Máximo (60 FPS).');
        else notifyFn('🔋 Perfil de rede: Economia (30 FPS).');
      }
      return profile;
    },
    getProfile() {
      return buildProfile();
    },
    getState() {
      return buildProfile();
    },
    onNativeNet,
    refresh() {
      return syncFromWebConnection(false);
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      conn?.removeEventListener?.('change', handleWebChange);
      if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
        window.removeEventListener('online', handleOnline);
        window.removeEventListener('offline', handleOffline);
      }
    },
  };
}
