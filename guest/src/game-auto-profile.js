// KamiHub v1.8.0 — Perfis Automáticos por Jogo / Aplicativo (Auto-Switch)
// Salva e restaura automaticamente controles Touch, WASD, recorte Split-Screen e nitidez
// ao detectar o jogo/aplicativo ativo compartilhado pelo Host.
// DOM 100% construído via createElement/textContent (sem injeção de markup).

import { normalizeLabelTheme } from './pad-art.js?v=194';

export const GAME_AUTO_PROFILE_STORE = 'kamihub.gameAutoProfiles.v1';

const MAX_EXE_LEN = 64;
const MAX_LABEL_LEN = 32;
const MAX_SAVED_PROFILES = 48;

const KNOWN_GAMES = Object.freeze({
  're5dx9.exe': 'RE5',
  're5dx10.exe': 'RE5',
  're5.exe': 'RE5',
  'biohazard5.exe': 'RE5',
  're4.exe': 'RE4',
  'bio4.exe': 'RE4',
  're6.exe': 'RE6',
  'bh6.exe': 'RE6',
  're2.exe': 'RE2',
  're3.exe': 'RE3',
  'robloxplayerbeta.exe': 'Roblox',
  'robloxplayerlauncher.exe': 'Roblox',
  'robloxstudiobeta.exe': 'Roblox Studio',
  'pcsx2-qt.exe': 'PCSX2',
  'pcsx2.exe': 'PCSX2',
  'pcsx2-avx2.exe': 'PCSX2',
  'dolphin.exe': 'Dolphin',
  'ppssppwindows64.exe': 'PPSSPP',
  'ppssppwindows.exe': 'PPSSPP',
  'ppsspp.exe': 'PPSSPP',
  'retroarch.exe': 'RetroArch',
  'rpcs3.exe': 'RPCS3',
  'cemu.exe': 'Cemu',
  'ryujinx.exe': 'Ryujinx',
  'yuzu.exe': 'Switch Emu',
  'suyu.exe': 'Switch Emu',
  'citron.exe': 'Switch Emu',
  'duckstation-qt-x64-releaseltcg.exe': 'DuckStation',
  'duckstation.exe': 'DuckStation',
  'melonds.exe': 'melonDS',
  'mgba.exe': 'mGBA',
  'minecraft.windows.exe': 'Minecraft',
  'javaw.exe': 'Minecraft',
  'gta5.exe': 'GTA V',
  'gtav.exe': 'GTA V',
  'playgtav.exe': 'GTA V',
  'eldenring.exe': 'Elden Ring',
  'streetfighter6.exe': 'SF6',
  'sf6.exe': 'SF6',
  'tekken8.exe': 'Tekken 8',
  'polaris-win64-shipping.exe': 'Tekken 8',
  'ittakestwo.exe': 'It Takes Two',
  'cuphead.exe': 'Cuphead',
  'overcooked2.exe': 'Overcooked 2',
  'stardewvalley.exe': 'Stardew Valley',
  'stardew valley.exe': 'Stardew Valley',
  'terraria.exe': 'Terraria',
  'rocketleague.exe': 'Rocket League',
  'valorant-win64-shipping.exe': 'Valorant',
  'valorant.exe': 'Valorant',
  'cs2.exe': 'CS2',
  'csgo.exe': 'CS2',
  'fortniteclient-win64-shipping.exe': 'Fortnite',
  'hollow_knight.exe': 'Hollow Knight',
  'celeste.exe': 'Celeste',
  'hades.exe': 'Hades',
  'hades2.exe': 'Hades II',
  'vlc.exe': 'VLC Cinema',
  'mpv.exe': 'MPV Cinema',
  'chrome.exe': 'Navegador',
  'msedge.exe': 'Navegador',
  'firefox.exe': 'Navegador',
  'brave.exe': 'Navegador',
  'opera.exe': 'Navegador',
});

/**
 * Normaliza o nome do executável para basename em minúsculas (<= 64 chars).
 * Remove caminhos Windows/POSIX e rejeita vazios ou caracteres de controle.
 */
export function normalizeGameExe(raw) {
  if (typeof raw !== 'string') return '';
  if (/[\u0000-\u001f\u007f]/.test(raw)) return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const parts = trimmed.split(/[\\/]/);
  let base = '';
  for (let i = parts.length - 1; i >= 0; i--) {
    const seg = parts[i].trim();
    if (seg) {
      base = seg;
      break;
    }
  }
  if (!base || base === '.' || base === '..') return '';
  if (/[<>:"|?*]/.test(base)) return '';
  const lowered = base.toLowerCase();
  if (lowered.length > MAX_EXE_LEN) return lowered.slice(0, MAX_EXE_LEN);
  return lowered;
}

function sanitizeDisplayLabel(raw) {
  if (typeof raw !== 'string') return '';
  const cleaned = raw
    .replace(/[\u0000-\u001f\u007f<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.slice(0, MAX_LABEL_LEN);
}

/**
 * Converte um nome de executável em um rótulo amigável para exibição (ex.: re5dx9.exe -> RE5).
 */
export function formatGameLabel(exe) {
  const norm = normalizeGameExe(exe);
  if (!norm) return '';
  if (Object.hasOwn(KNOWN_GAMES, norm)) {
    return KNOWN_GAMES[norm];
  }

  let stem = norm
    .replace(/\.(exe|app|bin|x86_64|sh)$/i, '')
    .replace(/(-win64-shipping|-win32-shipping|-shipping|_x64|-x64|_64|-qt|-avx2|dx9|dx10|dx11|dx12)$/i, '')
    .replace(/[-_.]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!stem) {
    stem = norm.replace(/\.(exe|app|bin)$/i, '');
  }

  const formatted = stem
    .split(' ')
    .filter(Boolean)
    .map((word) => {
      if (/^[a-z]{1,4}\d+$/i.test(word) || /^(2d|3d|vr|hd|pc|ps|ds|gb|gba|nes|snes|n64|rpg|fps|tps|mmo)$/i.test(word)) {
        return word.toUpperCase();
      }
      return word.charAt(0).toUpperCase() + word.slice(1);
    })
    .join(' ');

  return formatted.slice(0, MAX_LABEL_LEN) || norm.slice(0, MAX_LABEL_LEN);
}

function sanitizeFilter(raw) {
  const sharpen = raw?.sharpen === 'soft' || raw?.sharpen === 'strong' ? raw.sharpen : 'off';
  return {
    sharpen,
    darkBoost: Boolean(raw?.darkBoost),
    vivid: Boolean(raw?.vivid),
    warm: Boolean(raw?.warm),
  };
}

function sanitizeSplitCrop(raw) {
  if (!raw) return null;
  if (typeof raw === 'string') {
    const preset = raw.replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, 32);
    return preset ? { preset, fillMode: 'contain', customRect: null } : null;
  }
  if (typeof raw !== 'object') return null;
  const preset = typeof raw.preset === 'string'
    ? raw.preset.replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, 32) || 'full'
    : 'full';
  const fillMode = raw.fillMode === 'cover' || raw.fillMode === 'fill' ? raw.fillMode : 'contain';
  let customRect = null;
  if (raw.customRect && typeof raw.customRect === 'object') {
    const { x, y, w, h } = raw.customRect;
    if ([x, y, w, h].every((n) => Number.isFinite(Number(n)))) {
      customRect = { x: Number(x), y: Number(y), w: Number(w), h: Number(h) };
    }
  }
  return { preset, fillMode, customRect };
}

function sanitizeProfileEntry(exe, raw) {
  const normExe = normalizeGameExe(exe || raw?.exe);
  if (!normExe) return null;

  const label = sanitizeDisplayLabel(raw?.label) || formatGameLabel(normExe);
  const updatedAt = Number.isFinite(Number(raw?.updatedAt)) ? Number(raw.updatedAt) : Date.now();

  const rawPad = raw?.pad && typeof raw.pad === 'object' ? raw.pad : {};
  const padSensNum = Number(rawPad.sensitivity);
  const padSens = Number.isFinite(padSensNum) ? Math.max(50, Math.min(175, Math.round(padSensNum))) : 100;

  const pad = {
    labelTheme: normalizeLabelTheme(rawPad.labelTheme),
    layoutPreset: typeof rawPad.layoutPreset === 'string' ? rawPad.layoutPreset.slice(0, 32) : 'full',
    activeLayout: typeof rawPad.activeLayout === 'string' ? rawPad.activeLayout.slice(0, 48) : 'full',
    invertX: Boolean(rawPad.invertX),
    invertY: Boolean(rawPad.invertY),
    sensitivity: padSens,
  };

  const rawWasd = raw?.wasd && typeof raw.wasd === 'object' ? raw.wasd : {};
  const wasdSens = typeof rawWasd.sensitivity === 'string'
    ? rawWasd.sensitivity.slice(0, 16)
    : Number.isFinite(Number(rawWasd.sensitivity))
      ? Number(rawWasd.sensitivity)
      : 'normal';

  const wasd = {
    layoutPreset: typeof rawWasd.layoutPreset === 'string' ? rawWasd.layoutPreset.slice(0, 32) : 'roblox',
    sensitivity: wasdSens,
    invertX: Boolean(rawWasd.invertX),
    invertY: Boolean(rawWasd.invertY),
  };

  const rawViewer = raw?.viewer && typeof raw.viewer === 'object' ? raw.viewer : {};
  const viewer = {
    splitCrop: sanitizeSplitCrop(rawViewer.splitCrop),
    filter: sanitizeFilter(rawViewer.filter),
  };

  return { exe: normExe, label, updatedAt, pad, wasd, viewer };
}

function cloneProfile(p) {
  return p ? JSON.parse(JSON.stringify(p)) : null;
}

function readStorage(key) {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeStorage(key, value) {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

function ensureGapStyles() {
  if (typeof document === 'undefined' || document.getElementById('kh-gap-style')) return;
  const style = document.createElement('style');
  style.id = 'kh-gap-style';
  style.textContent = [
    '.kh-gap-widget { display:flex; flex-direction:column; gap:8px; padding:10px; background:var(--painel,#18203c); color:var(--texto,#f7f9ff); border:2px solid var(--contorno,#080b14); box-shadow:inset 0 0 0 1px var(--borda,#34447d), 3px 3px 0 var(--contorno,#080b14); font-family:var(--fonte-texto,"VT323",monospace); font-size:17px; line-height:1.15; border-radius:0; }',
    '.kh-gap-widget * { box-sizing:border-box; border-radius:0; }',
    '.kh-gap-head { display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap; }',
    '.kh-gap-game { display:flex; align-items:center; gap:6px; flex-wrap:wrap; min-width:0; }',
    '.kh-gap-game-name { color:var(--luz-amarela,#ffe37a); font-weight:700; }',
    '.kh-gap-game-exe { padding:1px 5px; background:var(--noite,#0c1329); border:1px solid var(--borda,#34447d); color:var(--ciano,#68e1fd); font-size:14px; }',
    '.kh-gap-btn { appearance:none; display:inline-flex; align-items:center; justify-content:center; gap:5px; min-height:32px; padding:4px 9px; background:var(--painel-claro,#1a2650); color:var(--texto,#f7f9ff); border:2px solid var(--contorno,#080b14); box-shadow:inset 0 0 0 1px var(--borda,#34447d), 2px 2px 0 var(--contorno,#080b14); font-family:var(--fonte-texto,"VT323",monospace); font-size:17px; cursor:pointer; touch-action:manipulation; }',
    '.kh-gap-btn:hover:not(:disabled) { background:var(--noite,#0c1329); color:var(--luz-amarela,#ffe37a); }',
    '.kh-gap-btn:disabled { opacity:.52; cursor:default; }',
    '.kh-gap-btn.is-primary { background:var(--ouro,#f5c84c); color:var(--sobre-ouro,#080b14); font-weight:700; box-shadow:inset 0 -2px 0 var(--ouro-escuro,#b98712), 2px 2px 0 var(--contorno,#080b14); }',
    '.kh-gap-btn.is-on { background:#184a36; color:#9effca; border-color:#080b14; box-shadow:inset 0 0 0 1px #48e59b, 2px 2px 0 var(--contorno,#080b14); }',
    '.kh-gap-btn.is-danger { background:#3a1420; color:#ff96a6; }',
    '.kh-gap-actions { display:flex; align-items:center; gap:6px; flex-wrap:wrap; }',
    '.kh-gap-list { display:flex; flex-direction:column; gap:5px; max-height:160px; overflow-y:auto; }',
    '.kh-gap-row { display:flex; align-items:center; justify-content:space-between; gap:6px; padding:5px 7px; background:var(--noite,#0c1329); border:2px solid var(--contorno,#080b14); box-shadow:inset 0 0 0 1px var(--borda,#34447d); }',
    '.kh-gap-row.is-current { border-color:var(--ouro,#f5c84c); }',
    '.kh-gap-row-info { display:flex; align-items:center; gap:6px; min-width:0; flex:1; flex-wrap:wrap; }',
    '.kh-gap-row-btns { display:inline-flex; gap:4px; flex-shrink:0; }',
    '.kh-gap-empty { margin:0; font-size:15px; color:var(--ciano,#68e1fd); opacity:.85; }',
    '.kh-gap-banner { position:fixed; top:14px; left:50%; transform:translateX(-50%); z-index:420; pointer-events:none; padding:7px 14px; background:var(--noite,#0c1329); color:var(--luz-amarela,#ffe37a); border:2px solid var(--contorno,#080b14); box-shadow:inset 0 0 0 1px var(--ouro,#f5c84c), 4px 4px 0 var(--contorno,#080b14); font-family:var(--fonte-texto,"VT323",monospace); font-size:19px; white-space:nowrap; }',
  ].join('\n');
  document.head.append(style);
}

export function createGameAutoProfile({
  storageKey = GAME_AUTO_PROFILE_STORE,
  onApply = null,
  onCapture = null,
  onNotify = null,
} = {}) {
  let enabled = true;
  const profiles = new Map();
  let current = null; // { exe, label } | null
  const widgets = new Set();
  let bannerEl = null;
  let bannerTimer = null;

  function load() {
    const raw = readStorage(storageKey);
    if (!raw || typeof raw !== 'object') return;
    if (typeof raw.enabled === 'boolean') enabled = raw.enabled;
    const map = raw.profiles && typeof raw.profiles === 'object' ? raw.profiles : {};
    for (const [k, v] of Object.entries(map)) {
      if (profiles.size >= MAX_SAVED_PROFILES) break;
      const entry = sanitizeProfileEntry(k, v);
      if (entry) profiles.set(entry.exe, entry);
    }
  }

  function persist() {
    const out = {};
    for (const [k, v] of profiles.entries()) out[k] = v;
    writeStorage(storageKey, { enabled, profiles: out });
  }

  function showToastBanner(text) {
    onNotify?.(text);
    if (typeof document === 'undefined' || !document.body) return;
    ensureGapStyles();
    clearTimeout(bannerTimer);
    if (!bannerEl) {
      bannerEl = document.createElement('div');
      bannerEl.className = 'kh-gap-banner';
      bannerEl.setAttribute('role', 'status');
      bannerEl.setAttribute('aria-live', 'polite');
    }
    bannerEl.textContent = text;
    if (!bannerEl.isConnected) document.body.append(bannerEl);
    bannerTimer = setTimeout(() => {
      bannerEl?.remove();
    }, 2800);
  }

  function listProfiles() {
    return Array.from(profiles.values())
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
      .map(cloneProfile);
  }

  function getProfile(exe) {
    const norm = normalizeGameExe(exe);
    return norm && profiles.has(norm) ? cloneProfile(profiles.get(norm)) : null;
  }

  function currentGame() {
    return current ? { ...current } : null;
  }

  function isEnabled() {
    return enabled;
  }

  function setEnabled(next) {
    enabled = Boolean(next);
    persist();
    refreshAllWidgets();
    return enabled;
  }

  function applyProfile(exe) {
    const norm = normalizeGameExe(exe);
    if (!norm || !profiles.has(norm)) return false;
    const snap = cloneProfile(profiles.get(norm));
    onApply?.(snap);
    showToastBanner(`🎮 Perfil carregado: ${snap.label}`);
    refreshAllWidgets();
    return true;
  }

  function setHostGame(payload = {}) {
    const norm = normalizeGameExe(payload?.exe || '');
    const prevExe = current?.exe || '';

    if (!norm) {
      const changed = Boolean(prevExe);
      current = null;
      if (changed) refreshAllWidgets();
      return { changed, applied: false, game: null, profile: null };
    }

    const label = sanitizeDisplayLabel(payload?.label) || formatGameLabel(norm);
    const changed = norm !== prevExe;
    current = { exe: norm, label };

    const saved = profiles.get(norm) || null;
    let applied = false;
    if (changed && enabled && saved) {
      const snap = cloneProfile(saved);
      onApply?.(snap);
      showToastBanner(`🎮 Perfil carregado: ${snap.label || label}`);
      applied = true;
    }

    refreshAllWidgets();
    return {
      changed,
      applied,
      game: { ...current },
      profile: saved ? cloneProfile(saved) : null,
    };
  }

  function saveCurrentForGame(exeOverride = '', labelOverride = '') {
    const targetExe = normalizeGameExe(exeOverride || current?.exe || '');
    if (!targetExe) {
      onNotify?.('Nenhum jogo ativo detectado no Host para salvar o perfil.');
      return null;
    }
    const captured = typeof onCapture === 'function' ? (onCapture() || {}) : {};
    const label = sanitizeDisplayLabel(labelOverride)
      || (current?.exe === targetExe ? current.label : '')
      || formatGameLabel(targetExe);

    const entry = sanitizeProfileEntry(targetExe, {
      exe: targetExe,
      label,
      updatedAt: Date.now(),
      pad: captured.pad,
      wasd: captured.wasd,
      viewer: captured.viewer,
    });
    if (!entry) return null;

    if (!profiles.has(targetExe) && profiles.size >= MAX_SAVED_PROFILES) {
      const oldest = Array.from(profiles.values()).sort((a, b) => a.updatedAt - b.updatedAt)[0];
      if (oldest) profiles.delete(oldest.exe);
    }

    profiles.set(targetExe, entry);
    persist();
    refreshAllWidgets();
    showToastBanner(`💾 Perfil salvo para ${entry.label}!`);
    return cloneProfile(entry);
  }

  function deleteProfile(exe) {
    const norm = normalizeGameExe(exe);
    if (!norm || !profiles.has(norm)) return false;
    const removed = profiles.get(norm);
    profiles.delete(norm);
    persist();
    refreshAllWidgets();
    onNotify?.(`Perfil removido: ${removed.label}`);
    return true;
  }

  function renderWidgetInto(root) {
    root.replaceChildren();

    const head = document.createElement('div');
    head.className = 'kh-gap-head';

    const gameInfo = document.createElement('div');
    gameInfo.className = 'kh-gap-game';

    const titleSpan = document.createElement('span');
    titleSpan.textContent = '🎮 Jogo atual:';

    const nameSpan = document.createElement('span');
    nameSpan.className = 'kh-gap-game-name';
    nameSpan.textContent = current ? current.label : 'Nenhum';

    gameInfo.append(titleSpan, nameSpan);

    if (current) {
      const exeTag = document.createElement('code');
      exeTag.className = 'kh-gap-game-exe';
      exeTag.textContent = current.exe;
      gameInfo.append(exeTag);
    }

    const toggleBtn = document.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.className = enabled ? 'kh-gap-btn is-on' : 'kh-gap-btn';
    toggleBtn.setAttribute('aria-pressed', String(enabled));
    toggleBtn.textContent = enabled ? 'Auto-Switch: ON' : 'Auto-Switch: OFF';
    toggleBtn.title = 'Trocar controles e tela automaticamente ao mudar de jogo no Host';
    toggleBtn.addEventListener('click', () => setEnabled(!enabled));

    head.append(gameInfo, toggleBtn);

    const actions = document.createElement('div');
    actions.className = 'kh-gap-actions';

    const saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.className = 'kh-gap-btn is-primary';
    saveBtn.disabled = !current;
    saveBtn.textContent = current
      ? `💾 Salvar p/ ${current.label}`
      : '💾 Salvar perfil deste jogo';
    saveBtn.title = current
      ? `Salvar layout Touch, WASD, Split-Screen e filtros para ${current.label}`
      : 'Aguardando o Host abrir um jogo para vincular o perfil';
    saveBtn.addEventListener('click', () => saveCurrentForGame());

    actions.append(saveBtn);

    const listWrap = document.createElement('div');
    listWrap.className = 'kh-gap-list';

    const savedList = listProfiles();
    if (!savedList.length) {
      const empty = document.createElement('p');
      empty.className = 'kh-gap-empty';
      empty.textContent = 'Nenhum perfil salvo ainda. Abra um jogo no Host e salve em 1 toque!';
      listWrap.append(empty);
    } else {
      for (const item of savedList) {
        const row = document.createElement('div');
        row.className = current?.exe === item.exe ? 'kh-gap-row is-current' : 'kh-gap-row';

        const info = document.createElement('div');
        info.className = 'kh-gap-row-info';

        const lbl = document.createElement('strong');
        lbl.textContent = item.label;

        const exeEl = document.createElement('code');
        exeEl.className = 'kh-gap-game-exe';
        exeEl.textContent = item.exe;

        info.append(lbl, exeEl);

        const rowBtns = document.createElement('div');
        rowBtns.className = 'kh-gap-row-btns';

        const applyBtn = document.createElement('button');
        applyBtn.type = 'button';
        applyBtn.className = 'kh-gap-btn';
        applyBtn.textContent = 'Aplicar';
        applyBtn.addEventListener('click', () => applyProfile(item.exe));

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'kh-gap-btn is-danger';
        delBtn.textContent = '×';
        delBtn.title = `Remover perfil de ${item.label}`;
        delBtn.setAttribute('aria-label', `Remover perfil de ${item.label}`);
        delBtn.addEventListener('click', () => deleteProfile(item.exe));

        rowBtns.append(applyBtn, delBtn);
        row.append(info, rowBtns);
        listWrap.append(row);
      }
    }

    root.append(head, actions, listWrap);
  }

  function refreshAllWidgets() {
    for (const w of widgets) {
      renderWidgetInto(w);
    }
  }

  function renderWidget() {
    if (typeof document === 'undefined') return null;
    ensureGapStyles();
    const section = document.createElement('section');
    section.className = 'kh-gap-widget';
    section.setAttribute('aria-label', 'Perfis automáticos por jogo');
    widgets.add(section);
    renderWidgetInto(section);
    return section;
  }

  function mountControl(container) {
    if (!container || typeof document === 'undefined') return null;
    const prev = container.querySelector(':scope > .kh-gap-widget');
    if (prev) {
      widgets.delete(prev);
      prev.remove();
    }
    const widget = renderWidget();
    if (widget) container.append(widget);
    return widget;
  }

  function destroy() {
    clearTimeout(bannerTimer);
    bannerTimer = null;
    bannerEl?.remove();
    bannerEl = null;
    for (const w of widgets) w.remove();
    widgets.clear();
  }

  load();

  return {
    setHostGame,
    saveCurrentForGame,
    applyProfile,
    deleteProfile,
    listProfiles,
    getProfile,
    setEnabled,
    isEnabled,
    currentGame,
    mountControl,
    renderWidget,
    destroy,
  };
}
