import { localRenderDelay } from './video-receiver.js?v=110';
import { createNativeStatsPanel } from './native-stats.js?v=110';
import { drawTip } from './gacha-cosmetics.js?v=110';
// KamiHub Desktop v0.7.5 — Controlador do Cliente Estático Web/Mobile (`web-guest/`)
// Segurança: código de sala lido EXCLUSIVAMENTE de `window.location.hash` (`#CODIGO`),
// renderização DOM segura usando estritamente `textContent` e `document.createElement`.

import {
  DEFAULT_INSTALLER_DOWNLOAD_URL,
  isValidRoomCode,
  normalizeRoomCode,
  parseGuestRoomCodeFromHash,
} from './kh02-protocol.js?v=110';
import {
  DEFAULT_WSS_BROKERS,
  resolveLoopbackBrokerOverride,
} from './mqtt-wss.js?v=110';
import {
  GuestWebRtcClient,
  computeVideoContentRect,
  LASER_HEX,
  detectGuestCapabilities,
  mapClientPointToTacticalNorm,
  mapVideoNormToCanvasPoint,
  sanitizeLaserColor,
  stripSubtitleHtml,
  validateWatchPartyUrl,
} from './guest-webrtc.js?v=110';
import { mountSocialRoom } from './social-room.js?v=110';
import { bindGuestPad } from './guest-pad.js?v=110';

const THEME_STORAGE_KEY = 'kamihub-guest-theme';
const INSTALLER_DISMISS_KEY = 'kamihub-guest-installer-dismissed';
const LASER_PING_TTL_MS = 1500;
const CLIMAS_BY_DAY = ['aurora', 'lareira', 'doces', 'nevasca', 'cyber', 'natal-classico', 'gala'];

const dom = {
  joinView: document.getElementById('guest-join-view'),
  joinForm: document.getElementById('guest-join-form'),
  joinNotice: document.getElementById('guest-join-notice'),
  codeInput: document.getElementById('guest-code-input'),
  nameInput: document.getElementById('guest-name-input'),
  joinBtn: document.getElementById('guest-join-btn'),
  joinThemeBtn: document.getElementById('guest-join-theme-btn'),
  joinInstallerLink: document.getElementById('guest-join-installer-link'),

  roomView: document.getElementById('guest-room-view'),
  roomCodeBadge: document.getElementById('guest-room-code-badge'),
  kh02Badge: document.getElementById('guest-kh02-badge'),
  routeBadge: document.getElementById('guest-route-badge'),
  videoStats: document.getElementById('guest-video-stats'),
  roomThemeBtn: document.getElementById('guest-room-theme-btn'),
  drawerToggleBtn: document.getElementById('guest-drawer-toggle-btn'),
  unreadBadge: document.getElementById('guest-unread-badge'),
  leaveBtn: document.getElementById('guest-leave-btn'),

  stageWrap: document.querySelector('.guest-stage-wrap'),
  stage: document.getElementById('guest-stage'),
  video: document.getElementById('guest-video'),
  wpVideo: document.getElementById('guest-wp-video'),
  wpCaption: document.getElementById('guest-wp-caption'),
  laserCanvas: document.getElementById('guest-laser-canvas'),
  waitingOverlay: document.getElementById('guest-waiting-overlay'),
  waitingTitle: document.getElementById('guest-waiting-title'),
  waitingDesc: document.getElementById('guest-waiting-desc'),
  waitingMeta: document.getElementById('guest-waiting-meta'),
  curtainOverlay: document.getElementById('guest-curtain-overlay'),
  curtainTarget: document.getElementById('guest-curtain-target'),
  autoplayBanner: document.getElementById('guest-autoplay-banner'),
  unlockAudioBtn: document.getElementById('guest-unlock-audio-btn'),

  volumeRange: document.getElementById('guest-volume-range'),
  volumeLabel: document.getElementById('guest-volume-label'),
  micBtn: document.getElementById('guest-mic-btn'),
  audioBtn: document.getElementById('guest-audio-btn'),
  audioDialog: document.getElementById('guest-audio-dialog'),
  micToggle: document.getElementById('guest-mic-toggle'),
  micState: document.getElementById('guest-mic-state'),
  joinMic: document.getElementById('guest-join-mic'),
  streamMute: document.getElementById('guest-stream-mute'),
  streamBoost: document.getElementById('guest-stream-boost'),
  voiceRange: document.getElementById('guest-voice-range'),
  voiceLabel: document.getElementById('guest-voice-label'),
  voiceMute: document.getElementById('guest-voice-mute'),
  outputMute: document.getElementById('guest-output-mute'),
  laserBtn: document.getElementById('guest-laser-btn'),
  laserColor: document.getElementById('guest-laser-color'),
  fullscreenBtn: document.getElementById('guest-fullscreen-btn'),

  drawerBackdrop: document.getElementById('guest-drawer-backdrop'),
  sidePanel: document.getElementById('guest-side-panel'),
  drawerCloseBtn: document.getElementById('guest-drawer-close-btn'),
  peersCount: document.getElementById('guest-peers-count'),
  peersList: document.getElementById('guest-peers-list'),
  chatLog: document.getElementById('guest-chat-log'),
  generalTab: document.getElementById('guest-general-tab'),
  generalPanel: document.getElementById('guest-general-panel'),
  kamiTab: document.getElementById('guest-kami-tab'),
  kamiPanel: document.getElementById('guest-kami-panel'),
  kamiLog: document.getElementById('guest-kami-log'),
  kamiTyping: document.getElementById('guest-kami-typing'),
  kamiInput: document.getElementById('guest-kami-input'),
  kamiForm: document.getElementById('guest-kami-form'),
  kamiFont: document.getElementById('guest-kami-font'),
  kamiFontValue: document.getElementById('guest-kami-font-value'),
  kamiContext: document.getElementById('guest-kami-context'),
  chatForm: document.getElementById('guest-chat-form'),
  chatInput: document.getElementById('guest-chat-input'),
  chatSendBtn: document.getElementById('guest-chat-send-btn'),
  installerBanner: document.getElementById('guest-installer-banner'),
  installerDismissBtn: document.getElementById('guest-installer-dismiss-btn'),

  fxCanvas: document.getElementById('guest-fx-canvas'),
  toast: document.getElementById('guest-toast'),
};

const caps = detectGuestCapabilities();

const AUDIO_PREFS = 'kamihub-guest-audio-v1';

function loadAudioPrefs() {
  let prefs;
  try { prefs = JSON.parse(localStorage.getItem(AUDIO_PREFS)); } catch {}
  const level = value => Number.isFinite(value) ? Math.max(0, Math.min(300, value)) : 100;
  return {
    volumePct: level(prefs?.volumePct),
    voicePct: level(prefs?.voicePct),
    streamMuted: prefs?.streamMuted === true,
    streamBoost: prefs?.streamBoost !== false,
    voicesMuted: prefs?.voicesMuted === true,
    outputMuted: prefs?.outputMuted === true,
  };
}

const state = {
  view: 'join', // 'join' | 'room'
  roomCode: '',
  displayName: 'Convidado',
  clientPlatform: caps.clientPlatform,
  wssConnected: false,
  wssBrokerCount: 0,
  route: 'connecting',
  codec: '',
  rttMs: 0,
  ...loadAudioPrefs(),
  micActive: false,
  micMuted: true,
  micPending: false,
  localSpeaking: false,
  laserActive: false,
  laserColor: 'amarelo',
  laserReceivedCount: 0,
  hasRemoteVideo: false,
  curtainActive: false,
  curtainTitle: '',
  curtainPeerId: null,
  wpActive: false,
  wpUrl: '',
  wpTitle: '',
  chatCount: 0,
  unreadCount: 0,
  drawerOpen: false,
  autoplayBlocked: false,
};

let client = null;
let socialRoom = null;
let toastTimer = 0;
let videoPeerId = null;
let latestStats = null;
const enginePanel = createNativeStatsPanel(document.getElementById('guest-engine-panel'));
let stopFrameSamples = null;
const guestPad = bindGuestPad({
  stage: dom.stage,
  button: document.getElementById('guest-pad-btn'),
  getClient: () => client,
  notify: showToast,
  onOpen() {
    setLaserActive(false);
    setDrawerOpen(false);
    dom.toast?.classList.add('hidden');
  },
});

// -------------------- Laser Overlay (On-Demand RAF: 0% CPU quando ocioso) --------------------

const laserPings = [];
let laserRafId = 0;
let laserCssW = 0;
let laserCssH = 0;
let laserDpr = 1;

function resizeLaserCanvas() {
  if (!dom.laserCanvas || !dom.stage) return;
  const rect = dom.stage.getBoundingClientRect();
  const cssW = Math.max(1, Math.round(rect.width));
  const cssH = Math.max(1, Math.round(rect.height));
  const dpr = Math.min(2, Math.max(1, Number(window.devicePixelRatio) || 1));
  if (cssW === laserCssW && cssH === laserCssH && dpr === laserDpr) return;
  laserCssW = cssW;
  laserCssH = cssH;
  laserDpr = dpr;
  dom.laserCanvas.width = Math.round(cssW * dpr);
  dom.laserCanvas.height = Math.round(cssH * dpr);
  if (laserPings.length > 0) {
    renderLaserFrame(performance.now());
  }
}

function getActiveVideoEl() {
  if (state.wpActive && dom.wpVideo && !dom.wpVideo.classList.contains('hidden')) {
    return dom.wpVideo;
  }
  return dom.video;
}

function renderLaserFrame(now) {
  laserRafId = 0;
  if (!dom.laserCanvas) return;
  const ctx = dom.laserCanvas.getContext('2d');
  if (!ctx) return;

  for (let i = laserPings.length - 1; i >= 0; i -= 1) {
    if (now - laserPings[i].createdAt >= LASER_PING_TTL_MS) {
      laserPings.splice(i, 1);
    }
  }

  ctx.setTransform(laserDpr, 0, 0, laserDpr, 0, 0);
  ctx.clearRect(0, 0, laserCssW || dom.laserCanvas.width, laserCssH || dom.laserCanvas.height);

  if (laserPings.length === 0) {
    return;
  }

  const videoEl = getActiveVideoEl();
  const w = laserCssW || dom.stage?.clientWidth || 1;
  const h = laserCssH || dom.stage?.clientHeight || 1;
  ctx.imageSmoothingEnabled = false;

  for (const ping of laserPings) {
    const age = Math.max(0, now - ping.createdAt);
    const t = Math.min(1, age / LASER_PING_TTL_MS);
    const alpha = Math.max(0, 1 - t * t);
    const pt = mapVideoNormToCanvasPoint(ping.xNorm, ping.yNorm, videoEl, w, h, 'contain');
    const hex = LASER_HEX[ping.color] || LASER_HEX.amarelo;
    const radius = Math.round(8 + t * 22);
    const px = Math.round(pt.x);
    const py = Math.round(pt.y);

    ctx.save();
    ctx.globalAlpha = alpha;

    // Anel quadrado pixelado expansivo
    ctx.strokeStyle = '#060A18';
    ctx.lineWidth = 4;
    ctx.strokeRect(px - radius, py - radius, radius * 2, radius * 2);
    ctx.strokeStyle = hex;
    ctx.lineWidth = 2;
    ctx.strokeRect(px - radius, py - radius, radius * 2, radius * 2);

    // Mira central 16-bit
    ctx.fillStyle = '#060A18';
    ctx.fillRect(px - 5, py - 5, 10, 10);
    ctx.fillStyle = hex;
    ctx.fillRect(px - 3, py - 3, 6, 6);
    drawTip(ctx,px,py,ping.peerId);

    // Etiqueta curta do autor
    if (ping.author) {
      ctx.font = 'bold 13px monospace';
      const label = ping.author.slice(0, 16);
      const tw = Math.ceil(ctx.measureText(label).width) + 10;
      const lx = Math.max(4, Math.min(w - tw - 4, px + 10));
      const ly = Math.max(18, py - 10);
      ctx.fillStyle = '#060A18';
      ctx.fillRect(lx, ly - 14, tw, 18);
      ctx.strokeStyle = hex;
      ctx.lineWidth = 1;
      ctx.strokeRect(lx + 0.5, ly - 13.5, tw - 1, 17);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(label, lx + 5, ly - 1);
    }

    ctx.restore();
  }

  laserRafId = window.requestAnimationFrame(renderLaserFrame);
}

function pushLaserPing({ xNorm, yNorm, color, author, peerId }) {
  resizeLaserCanvas();
  laserPings.push({
    peerId,
    xNorm,
    yNorm,
    color: sanitizeLaserColor(color),
    author: String(author || '').trim().slice(0, 18),
    createdAt: performance.now(),
  });
  if (laserPings.length > 24) {
    laserPings.splice(0, laserPings.length - 24);
  }
  if (!laserRafId) {
    laserRafId = window.requestAnimationFrame(renderLaserFrame);
  }
}

function clearLaserOverlay() {
  laserPings.length = 0;
  if (laserRafId) {
    window.cancelAnimationFrame(laserRafId);
    laserRafId = 0;
  }
  if (dom.laserCanvas) {
    const ctx = dom.laserCanvas.getContext('2d');
    if (ctx) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, dom.laserCanvas.width, dom.laserCanvas.height);
    }
  }
}

// -------------------- Clima 16-bit Leve (pausado durante vídeo ou reduced-motion) --------------------

const reducedMotionMq =
  typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
let fxRafId = 0;
let fxParticles = [];

function shouldRunAmbientFx() {
  if (document.hidden) return false;
  if (reducedMotionMq && reducedMotionMq.matches) return false;
  if (state.view === 'room' && (state.hasRemoteVideo || state.wpActive)) return false;
  return true;
}

function stopAmbientFx() {
  if (fxRafId) {
    window.cancelAnimationFrame(fxRafId);
    fxRafId = 0;
  }
  if (dom.fxCanvas) {
    const ctx = dom.fxCanvas.getContext('2d');
    if (ctx) ctx.clearRect(0, 0, dom.fxCanvas.width, dom.fxCanvas.height);
  }
}

function syncAmbientFx() {
  if (!dom.fxCanvas) return;
  if (!shouldRunAmbientFx()) {
    stopAmbientFx();
    return;
  }
  if (fxRafId) return;

  const w = Math.max(1, window.innerWidth);
  const h = Math.max(1, window.innerHeight);
  dom.fxCanvas.width = w;
  dom.fxCanvas.height = h;
  const count = w < 640 ? 22 : 38;
  fxParticles = Array.from({ length: count }, () => ({
    x: Math.random() * w,
    y: Math.random() * h,
    size: Math.random() < 0.45 ? 2 : 3,
    speed: 0.35 + Math.random() * 0.75,
    drift: (Math.random() - 0.5) * 0.35,
  }));

  const step = () => {
    fxRafId = 0;
    if (!shouldRunAmbientFx() || !dom.fxCanvas) {
      stopAmbientFx();
      return;
    }
    const ctx = dom.fxCanvas.getContext('2d');
    if (!ctx) return;
    const cw = dom.fxCanvas.width;
    const ch = dom.fxCanvas.height;
    const isTerror = document.documentElement.dataset.tema === 'terror';
    ctx.clearRect(0, 0, cw, ch);
    ctx.fillStyle = isTerror ? 'rgba(255, 115, 128, 0.35)' : 'rgba(232, 243, 255, 0.55)';

    for (const p of fxParticles) {
      p.y += isTerror ? p.speed * 4.2 : p.speed;
      p.x += isTerror ? -0.45 : p.drift;
      if (p.y > ch + 6) {
        p.y = -4;
        p.x = Math.random() * cw;
      }
      if (p.x < -4) p.x = cw + 2;
      if (p.x > cw + 4) p.x = -2;
      if (isTerror) {
        ctx.fillRect(Math.round(p.x), Math.round(p.y), 1, 7);
      } else {
        ctx.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size);
      }
    }
    fxRafId = window.requestAnimationFrame(step);
  };

  fxRafId = window.requestAnimationFrame(step);
}

// -------------------- UI Helpers (100% textContent / createElement) --------------------

function showToast(msg, isDanger = false) {
  if (!dom.toast) return;
  dom.toast.textContent = String(msg || '');
  dom.toast.classList.toggle('is-danger', Boolean(isDanger));
  dom.toast.classList.remove('hidden');
  if (toastTimer) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    dom.toast.classList.add('hidden');
    toastTimer = 0;
  }, 3200);
}

function setJoinNotice(msg, isWarn = false) {
  if (!dom.joinNotice) return;
  const text = String(msg || '').trim();
  if (!text) {
    dom.joinNotice.textContent = '';
    dom.joinNotice.classList.add('hidden');
    dom.joinNotice.classList.remove('is-warn');
    return;
  }
  dom.joinNotice.textContent = text;
  dom.joinNotice.classList.toggle('is-warn', Boolean(isWarn));
  dom.joinNotice.classList.remove('hidden');
}

function syncThemeButtons() {
  const isTerror = document.documentElement.dataset.tema === 'terror';
  if (dom.joinThemeBtn) {
    dom.joinThemeBtn.textContent = isTerror ? 'Tema: Terror' : 'Tema: Natal';
  }
  if (dom.roomThemeBtn) {
    dom.roomThemeBtn.textContent = isTerror ? 'Terror' : 'Natal';
  }
}

function toggleGuestTheme() {
  const root = document.documentElement;
  const current = root.dataset.tema === 'terror' ? 'terror' : 'natal';
  const next = current === 'terror' ? 'natal' : 'terror';
  if (next === 'terror') {
    root.dataset.tema = 'terror';
    root.dataset.dia = '5';
    root.dataset.clima = 'terror';
  } else {
    const today = new Date().getDay();
    const natalDay = today === 5 ? 5 : today;
    root.dataset.tema = 'natal';
    root.dataset.dia = String(natalDay);
    root.dataset.clima = CLIMAS_BY_DAY[natalDay] || 'natal-classico';
  }
  try {
    sessionStorage.setItem(THEME_STORAGE_KEY, next);
  } catch {}
  syncThemeButtons();
}

function isMobileDrawerMode() {
  return window.innerWidth <= 820 || (window.innerHeight <= 540 && window.innerWidth <= 1100);
}

function updateUnreadBadge() {
  if (!dom.unreadBadge) return;
  if (state.unreadCount > 0 && isMobileDrawerMode() && !state.drawerOpen) {
    dom.unreadBadge.textContent = state.unreadCount > 99 ? '99+' : String(state.unreadCount);
    dom.unreadBadge.classList.remove('hidden');
  } else {
    dom.unreadBadge.textContent = '0';
    dom.unreadBadge.classList.add('hidden');
  }
}

function setDrawerOpen(open) {
  const next = Boolean(open) && isMobileDrawerMode();
  if (next) guestPad.pause();
  state.drawerOpen = next;
  if (dom.sidePanel) {
    dom.sidePanel.classList.toggle('is-open', next);
  }
  if (dom.drawerBackdrop) {
    dom.drawerBackdrop.classList.toggle('hidden', !next);
  }
  if (dom.drawerToggleBtn) {
    dom.drawerToggleBtn.setAttribute('aria-expanded', String(next));
  }
  if (next) {
    state.unreadCount = 0;
  }
  updateUnreadBadge();
}

function setKamiFont(value) {
  const px = Number.isInteger(value) && value >= 14 && value <= 26 ? value : 18;
  dom.kamiFont.value = String(px);
  dom.kamiFontValue.value = px + ' px';
  dom.kamiPanel.style.setProperty('--guest-kami-font-size', px + 'px');
}

function showKamiContext(used, limit) {
  const label = limit ? `Histórico da Kami: ${used} de ${limit} rodadas` : 'Histórico da Kami indisponível';
  dom.kamiContext.title = label;
  dom.kamiContext.setAttribute('aria-label', label);
  dom.kamiContext.firstElementChild.textContent = limit ? `${used}/${limit}` : '—';
  dom.kamiContext.style.setProperty('--history-fill', limit ? (100 * used / limit) + '%' : '0%');
}

function selectKamiChannel(selected) {
  dom.generalPanel.classList.toggle('hidden', selected);
  dom.kamiPanel.classList.toggle('hidden', !selected);
  dom.generalTab.setAttribute('aria-pressed', String(!selected));
  dom.kamiTab.setAttribute('aria-pressed', String(selected));
  const log = selected ? dom.kamiLog : dom.chatLog;
  log.scrollTop = log.scrollHeight;
  if (selected) client?.requestKamiContext();
}

function resetGuestChats() {
  dom.chatLog.replaceChildren();
  dom.kamiLog.replaceChildren();
  dom.chatInput.value = '';
  dom.kamiInput.value = '';
  dom.kamiTyping.textContent = '';
  showKamiContext();
  selectKamiChannel(false);
}

function appendChatMessage(author, text, isSystem = false, log = dom.chatLog, peerId = '') {
  if (!log) return;
  const row = document.createElement('div');
  row.className = isSystem ? 'guest-chat-msg is-system' : 'guest-chat-msg';

  if (isSystem) {
    row.textContent = String(text || '');
  } else {
    const authorEl = document.createElement('strong');
    authorEl.className = 'guest-chat-author';
    if(log===dom.chatLog)authorEl.dataset.ggPeer=peerId;
    authorEl.textContent = `${String(author || 'Amigo')}:`;
    const bodyEl = document.createElement('span');
    bodyEl.className = 'guest-chat-text';
    bodyEl.textContent = String(text || '');
    row.append(authorEl, bodyEl);
    if (log === dom.chatLog) state.chatCount += 1;
  }

  log.appendChild(row);
  while (log.childElementCount > 150) {
    log.removeChild(log.firstElementChild);
  }
  log.scrollTop = log.scrollHeight;
}

function renderPeersList() {
  socialRoom?.refresh();
  if (!dom.peersList) return;
  const remotePeers = client ? client.getPeers() : [];
  dom.peersList.replaceChildren();

  const items = [
    {
      id: client?.localPeerId || 'local',
      name: `${state.displayName} (Você)`,
      speaking: Boolean(state.localSpeaking),
      tag: state.micMuted ? 'Mic mudo' : 'Voz',
    },
    ...remotePeers.map((p) => ({
      id: p.id,
      name: p.name,
      speaking: Boolean(p.speaking),
      tag: p.hasVideo ? 'Tela' : 'Sala',
    })),
  ];

  for (const item of items) {
    const li = document.createElement('li');
    li.className = item.speaking ? 'guest-peer-item is-speaking' : 'guest-peer-item';

    const nameEl = document.createElement('span');
    nameEl.className = 'guest-peer-name';
    nameEl.dataset.ggPeer=item.id;
    nameEl.textContent = item.name;

    const badgeEl = document.createElement('span');
    badgeEl.className = item.speaking ? 'guest-peer-badge is-speaking' : 'guest-peer-badge';
    badgeEl.textContent = item.speaking ? 'Falando' : item.tag;

    li.append(nameEl, badgeEl);
    dom.peersList.appendChild(li);
  }

  if (dom.peersCount) {
    dom.peersCount.textContent = String(items.length);
  }
}

// Amostrar até 4 vezes/s evita trabalho de interface a cada quadro no telefone.
function sampleVideoFrames() {
  stopFrameSamples?.();
  stopFrameSamples = null;
  const video = dom.video;
  const peerId = videoPeerId;
  if (!peerId || !video?.requestVideoFrameCallback || document.hidden ||
      state.curtainActive || state.wpActive) return;
  let stopped = false;
  let frame, timer, estimate;
  const schedule = () => {
    frame = video.requestVideoFrameCallback((_, meta) => {
      if (stopped) return;
      const elapsed = localRenderDelay(meta);
      if (elapsed !== null) {
        estimate = estimate == null ? elapsed : estimate * 0.5 + elapsed * 0.5;
        client?.setVideoRenderDelay(peerId, estimate);
      } else {
        estimate = null;
        client?.setVideoRenderDelay(peerId, null);
      }
      timer = window.setTimeout(schedule, 250);
    });
  };
  schedule();
  stopFrameSamples = () => {
    stopped = true;
    window.clearTimeout(timer);
    video.cancelVideoFrameCallback?.(frame);
    client?.setVideoRenderDelay(peerId, null);
  };
}

function resetVideoStats(peerId = null) {
  videoPeerId = peerId;
  latestStats = null;
  state.route = 'connecting';
  state.codec = '';
  state.rttMs = 0;
  sampleVideoFrames();
  renderRouteBadge();
}

function renderVideoStats() {
  if (!dom.videoStats?.open) return;
  const stats = latestStats;
  const receiver = !state.wpActive && client?.peers.get(videoPeerId);
  enginePanel.show(videoPeerId, receiver?.nativeStream ? 'native' : receiver ? 'compatible' : null);
  const video = stats?.videoActive && stats.focused && !state.curtainActive && !state.wpActive ? stats : null;
  const source = video ? [
    video.frameWidth && video.frameHeight ? `${video.frameWidth}×${video.frameHeight}` : '',
    Number.isFinite(video.fps) ? `${video.fps} FPS` : '',
    video.codec,
    video.route !== 'connecting' ? video.route?.toUpperCase() : '',
  ].filter(Boolean).join(' · ') : '';
  document.getElementById('guest-stats-source').textContent = source || 'Aguardando vídeo';
  function metric(id, value, unit = 'ms') {
    document.getElementById('guest-stats-' + id).textContent = Number.isFinite(value)
      ? value.toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' ' + unit : '—';
  }
  metric('render', video?.renderMs);
  metric('rtt', stats?.rttMs);
  metric('buffer', video?.bufferMs);
  metric('decode', video?.decodeMs);
  if (video?.bitrateKbps > 0 && video.bitrateKbps < 1000) {
    metric('bitrate', video.bitrateKbps, 'kb/s');
  } else {
    metric('bitrate', video?.bitrateMbps, 'Mb/s');
  }
  metric('loss', video?.lossPct, '%');
}

function renderRouteBadge() {
  if (!dom.routeBadge) return;
  renderVideoStats();
  const peers = client ? client.getPeers() : [];
  let label = 'Conectando...';
  let isLive = false;
  let isRelay = false;

  if (!state.wssConnected && peers.length === 0) {
    label = 'Conectando...';
  } else if (peers.length === 0) {
    label = 'Aguardando Host';
  } else {
    const route = state.route || 'connecting';
    const routeText =
      route === 'lan'
        ? 'LAN'
        : route === 'p2p'
          ? 'P2P'
          : route === 'relay'
            ? 'Relay'
            : 'Conectando';
    const codecSuffix = state.codec && window.innerWidth > 600 ? ` · ${state.codec}` : '';
    const rttSuffix = state.rttMs > 0 ? ` · ${Math.round(state.rttMs)}ms` : '';
    label = `${routeText}${codecSuffix}${rttSuffix} ▾`;
    isLive = route === 'lan' || route === 'p2p';
    isRelay = route === 'relay';
  }

  dom.routeBadge.textContent = label;
  dom.routeBadge.classList.toggle('is-live', isLive);
  dom.routeBadge.classList.toggle('is-relay', isRelay);
}

function renderStageOverlays() {
  socialRoom?.refresh();
  const peers = client?.getPeers() || [];
  const host = peers.find(p => p.id === (videoPeerId || client?.roomOwnerPeerId)) || peers[0];
  // ontrack pode ser chamado antes de existir uma rota de mídia ou um quadro.
  const hasFrame = state.hasRemoteVideo && dom.video?.readyState >= 2;
  const showWaiting = !state.wpActive && (!hasFrame || host?.interrupted);
  if (dom.waitingOverlay) {
    dom.waitingOverlay.classList.toggle('hidden', !showWaiting);
  }
  if (dom.waitingTitle && dom.waitingDesc) {
    const peerCount = peers.length;
    if (client?.roomGate.status === 'waiting') {
      dom.waitingTitle.textContent = 'Pedido de entrada enviado';
      dom.waitingDesc.textContent = 'Aguardando a confirmação do anfitrião.';
    } else if (client?.roomGate.status === 'declined') {
      dom.waitingTitle.textContent = 'Pedido encerrado';
      dom.waitingDesc.textContent = 'Para tentar de novo, saia e entre na sala novamente.';
    } else if (!state.wssConnected && peerCount === 0) {
      dom.waitingTitle.textContent = 'Conectando à sala cifrada...';
      dom.waitingDesc.textContent = 'Estabelecendo canal KH02 ponta a ponta pelos brokers WSS...';
    } else if (peerCount === 0) {
      dom.waitingTitle.textContent = `Sala ${state.roomCode} pronta`;
      dom.waitingDesc.textContent = 'Aguardando o anfitrião entrar na sala.';
    } else if (host.interrupted) {
      dom.waitingTitle.textContent = 'Tentando conectar o vídeo';
      dom.waitingDesc.textContent = host.relayAvailable
        ? 'A conexão direta demorou. Tentando uma rota alternativa…'
        : 'Se não conectar, troque de rede ou peça ao anfitrião para configurar o relay TURN em Sistema.';
    } else if (!host.connected) {
      dom.waitingTitle.textContent = 'Conectando ao anfitrião…';
      dom.waitingDesc.textContent = 'Sala encontrada. Testando a conexão entre os dispositivos.';
    } else if (host.streaming || state.hasRemoteVideo) {
      dom.waitingTitle.textContent = 'Abrindo a transmissão…';
      dom.waitingDesc.textContent = 'Conexão estabelecida. Aguardando a primeira imagem.';
    } else {
      dom.waitingTitle.textContent = 'Conectado ao Host';
      dom.waitingDesc.textContent = 'Conectado à sala · Aguardando o Host iniciar a transmissão...';
    }
  }

  if (dom.curtainOverlay) {
    dom.curtainOverlay.classList.toggle('hidden', !state.curtainActive);
  }
  if (dom.curtainTarget) {
    dom.curtainTarget.textContent = state.curtainTitle ? `Janela protegida: ${state.curtainTitle}` : '';
  }

  if (dom.autoplayBanner) {
    dom.autoplayBanner.classList.toggle('hidden', !state.autoplayBlocked);
  }

  syncAmbientFx();
}

dom.video?.addEventListener('loadeddata', renderStageOverlays);
dom.video?.addEventListener('playing', renderStageOverlays);

function renderMicButton() {
  const live = state.micActive && !state.micMuted;
  const pending = state.micPending;
  const action = pending ? 'Cancelar' : live ? 'Mutar' : 'Ligar';
  const label = pending ? 'Cancelar pedido de microfone' : action + ' microfone';
  for (const btn of [dom.micBtn, dom.micToggle]) {
    btn.setAttribute('aria-pressed', String(live));
    btn.setAttribute('aria-label', label);
    btn.classList.toggle('is-active', live && !state.localSpeaking);
    btn.classList.toggle('is-speaking', live && state.localSpeaking);
    btn.title = label;
  }
  dom.micBtn.textContent = pending ? 'Cancelar' : live ? 'Mic ligado' : 'Mic mudo';
  dom.micToggle.textContent = action;
  dom.micState.textContent = pending ? 'Aguardando permissão' :
    !live ? 'Desligado' : state.localSpeaking ? 'Falando' : 'Ligado';
}

async function toggleGuestMic() {
  const current = client;
  if (!current) return;
  try {
    await current.toggleMic();
  } catch {
    if (client !== current) return;
    dom.micState.textContent = 'Sem acesso ao microfone';
    showToast('Microfone indisponível. Confira a permissão do navegador.', true);
  }
}

function applyMovieAudio() {
  if (!dom.wpVideo) return;
  dom.wpVideo.muted = state.outputMuted || state.streamMuted || state.volumePct === 0;
  try { dom.wpVideo.volume = Math.min(1, state.volumePct / 100); } catch {}
}

function applyAudioMix(save = false) {
  const { volumePct, voicePct, streamMuted, streamBoost, voicesMuted, outputMuted } = state;
  client?.setStreamVolume(volumePct);
  client?.setStreamBoost(streamBoost);
  client?.setStreamMuted(streamMuted);
  client?.setVoiceMix(voicePct, voicesMuted);
  client?.setDeafened(outputMuted);
  applyMovieAudio();
  dom.outputMute.checked = outputMuted;
  dom.audioBtn.textContent = outputMuted ? 'Sem som' : 'Áudio';
  dom.audioBtn.classList.toggle('is-quiet', outputMuted);
  // O player de um filme por URL só aceita volume de 0 a 1.
  dom.volumeRange.max = state.wpActive ? '100' : '300';
  dom.streamBoost.checked = streamBoost;
  dom.streamBoost.closest('label').hidden = state.wpActive;
  for (const [slider, label, button, pct, muted, source] of [
    [dom.volumeRange, dom.volumeLabel, dom.streamMute, Math.min(volumePct, Number(dom.volumeRange.max)), streamMuted, 'jogo ou filme'],
    [dom.voiceRange, dom.voiceLabel, dom.voiceMute, voicePct, voicesMuted, 'vozes dos amigos'],
  ]) {
    slider.value = String(pct);
    label.textContent = pct + '%';
    button.setAttribute('aria-pressed', String(muted));
    button.textContent = muted ? 'Ouvir' : 'Silenciar';
    button.setAttribute('aria-label', button.textContent + ' ' + source);
  }
  // Nenhuma preferência de reprodução concede acesso ao microfone na próxima sala.
  if (save) {
    try {
      localStorage.setItem(AUDIO_PREFS, JSON.stringify({
        volumePct, voicePct, streamMuted, streamBoost, voicesMuted, outputMuted,
      }));
    } catch {}
  }
}

function setLaserActive(enabled) {
  if (enabled) guestPad.pause();
  state.laserActive = Boolean(enabled);
  if (dom.laserBtn) {
    dom.laserBtn.setAttribute('aria-pressed', String(state.laserActive));
    dom.laserBtn.classList.toggle('is-active', state.laserActive);
  }
  if (dom.laserCanvas) {
    dom.laserCanvas.classList.toggle('is-laser-active', state.laserActive);
  }
}

function setAutoplayBlockedUi(blocked) {
  state.autoplayBlocked = Boolean(blocked);
  renderStageOverlays();
}

// -------------------- Watch-Party (URL direta sincronizada) --------------------

function stopWatchPartyUi() {
  state.wpActive = false;
  applyAudioMix();
  sampleVideoFrames();
  guestPad.setBlocked(false);
  state.wpUrl = '';
  state.wpTitle = '';
  if (dom.wpVideo) {
    try {
      dom.wpVideo.pause();
      dom.wpVideo.playbackRate = 1.0;
      dom.wpVideo.removeAttribute('src');
      dom.wpVideo.load();
    } catch {}
    dom.wpVideo.classList.add('hidden');
  }
  if (dom.video) {
    dom.video.classList.remove('hidden');
  }
  if (dom.wpCaption) {
    dom.wpCaption.textContent = '';
    dom.wpCaption.classList.add('hidden');
  }
  renderStageOverlays();
}

function handleWatchPartyMessage(msg) {
  if (!msg || typeof msg !== 'object') return;
  const type = msg.type;

  if (type === 'wp-stop') {
    stopWatchPartyUi();
    appendChatMessage('Sistema', 'Watch-Party encerrado pelo Host.', true);
    return;
  }

  if (type === 'wp-load') {
    if (msg.mode === 'local' && !msg.url) {
      if (dom.wpCaption) {
        dom.wpCaption.textContent = 'Watch-Party de arquivo local ativo no Host (disponível no app Desktop).';
        dom.wpCaption.classList.remove('hidden');
      }
      return;
    }

    const check = validateWatchPartyUrl(msg.url);
    if (!check.ok) return;

    state.wpActive = true;
    sampleVideoFrames();
    guestPad.setBlocked(true);
    state.wpUrl = check.url;
    state.wpTitle = String(msg.title || 'Watch-Party').slice(0, 80);

    if (dom.video) dom.video.classList.add('hidden');
    if (dom.wpVideo) {
      dom.wpVideo.classList.remove('hidden');
      dom.wpVideo.playbackRate = 1.0;
      applyAudioMix();
      dom.wpVideo.src = check.url;
      dom.wpVideo.load();
      const startTime = Number(msg.time);
      if (Number.isFinite(startTime) && startTime > 0) {
        try {
          dom.wpVideo.currentTime = startTime;
        } catch {}
      }
      if (msg.paused === false) {
        const p = dom.wpVideo.play();
        if (p && typeof p.catch === 'function') {
          p.catch((err) => {
            if (err?.name === 'NotAllowedError') setAutoplayBlockedUi(true);
          });
        }
      }
    }
    if (dom.wpCaption) {
      dom.wpCaption.textContent = `🎬 Watch-Party: ${state.wpTitle}`;
      dom.wpCaption.classList.remove('hidden');
    }
    client?.sendWatchPartyReady({ mode: 'url', title: state.wpTitle });
    renderStageOverlays();
    return;
  }

  if (type === 'wp-sync') {
    if (!state.wpActive || !dom.wpVideo) return;
    const remoteTime = Number(msg.time);
    const paused = Boolean(msg.paused);
    if (Number.isFinite(remoteTime) && remoteTime >= 0) {
      const rttSec = Math.max(0, (state.rttMs || 0) / 2000);
      const targetTime = paused ? remoteTime : remoteTime + rttSec;
      const localTime = Number.isFinite(dom.wpVideo.currentTime) ? dom.wpVideo.currentTime : 0;
      const drift = targetTime - localTime;
      const absDrift = Math.abs(drift);

      if (msg.action === 'seek' || paused || absDrift > 1.2) {
        dom.wpVideo.playbackRate = 1.0;
        if (!paused || absDrift > 0.2) {
          try {
            dom.wpVideo.currentTime = targetTime;
          } catch {}
        }
      } else if (absDrift > 0.15) {
        dom.wpVideo.playbackRate = drift > 0 ? 1.04 : 0.96;
      } else {
        dom.wpVideo.playbackRate = 1.0;
      }
    }

    if (paused) {
      dom.wpVideo.pause();
    } else {
      const p = dom.wpVideo.play();
      if (p && typeof p.catch === 'function') {
        p.catch((err) => {
          if (err?.name === 'NotAllowedError') setAutoplayBlockedUi(true);
        });
      }
    }

    if (typeof msg.caption === 'string' && dom.wpCaption) {
      const cleanCap = stripSubtitleHtml(msg.caption);
      dom.wpCaption.textContent = cleanCap;
      dom.wpCaption.classList.toggle('hidden', !cleanCap);
    }
  }
}

// -------------------- Sessão WebRTC + KH02 --------------------

function resolveActiveBrokers() {
  const loopbackOverride = resolveLoopbackBrokerOverride(window.location);
  return loopbackOverride ? [loopbackOverride] : [...DEFAULT_WSS_BROKERS];
}

function clearSocialRoom() {
  socialRoom?.destroy();
  socialRoom = null;
}

function enterRoom(rawCode, rawName) {
  const code = normalizeRoomCode(rawCode);
  if (!isValidRoomCode(code)) {
    setJoinNotice('Digite um código válido de 6 letras ou números.', true);
    showToast('Código da sala precisa ter 6 caracteres.', true);
    dom.codeInput?.focus();
    return false;
  }

  const displayName = String(rawName ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, 24) || 'Convidado';

  clearSocialRoom();
  if (client) {
    client.leave();
    client = null;
  }

  state.view = 'room';
  state.roomCode = code;
  state.displayName = displayName;
  state.wssConnected = false;
  state.wssBrokerCount = 0;
  state.route = 'connecting';
  state.codec = '';
  state.rttMs = 0;
  state.hasRemoteVideo = false;
  state.curtainActive = false;
  state.curtainTitle = '';
  state.curtainPeerId = null;
  state.chatCount = 0;
  state.unreadCount = 0;
  state.laserReceivedCount = 0;
  stopWatchPartyUi();
  clearLaserOverlay();
  setLaserActive(false);

  // Atualiza apenas o #fragmento (código nunca vai para ?query)
  if (window.location.hash !== `#${code}`) {
    try {
      window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#${code}`);
    } catch {
      window.location.hash = code;
    }
  }

  if (dom.joinView) dom.joinView.classList.add('hidden');
  if (dom.roomView) dom.roomView.classList.remove('hidden');
  if (dom.roomCodeBadge) dom.roomCodeBadge.textContent = code;
  resetGuestChats();

  appendChatMessage('Sistema', `Entrando na sala ${code} com sinalização cifrada KH02...`, true);

  client = new GuestWebRtcClient({
    onSocial: (peer, topic, payload) => socialRoom?.receive(peer, topic, payload),
    onPeerControlReady: id => socialRoom?.sync(id),
    onRemoteAdaptiveCrop: () => socialRoom?.refresh(),
    onPadGrant: guestPad.setGrant,
    onEntryStatus: () => renderStageOverlays(),
    onConnectionChanged: renderStageOverlays,
    onPeerInterrupted: (_id, name, wasConnected) => {
      renderStageOverlays();
      if (wasConnected) showToast(`Reconectando com ${name}…`);
    },
    onPeerRestored: (id, name) => {
      socialRoom?.sync(id);
      renderStageOverlays();
      showToast(`Conexão com ${name} estabelecida.`);
    },
    onStatus: (status) => {
      state.wssConnected = Boolean(status?.connected);
      state.wssBrokerCount = Number(status?.wssConnected) || 0;
      renderRouteBadge();
      renderStageOverlays();
    },
    onPeerJoined: (_peerId, name) => {
      renderPeersList();
      renderRouteBadge();
      renderStageOverlays();
      appendChatMessage('Sistema', `${name} está na sala.`, true);
    },
    onPeerUpdated: () => {
      renderPeersList();
    },
    onPeerLeft: (peerId, name) => {
      enginePanel.update(peerId, null);
      if (state.curtainPeerId === peerId) {
        state.curtainActive = false;
        state.curtainTitle = '';
        state.curtainPeerId = null;
        sampleVideoFrames();
      }
      if (!videoPeerId && !client?.getPeers().length) resetVideoStats();
      renderPeersList();
      renderRouteBadge();
      renderStageOverlays();
      appendChatMessage('Sistema', `${name} saiu da sala.`, true);
    },
    onPeerSpeakingChanged: () => {
      renderPeersList();
    },
    onLocalSpeakingChanged: (speaking) => {
      state.localSpeaking = Boolean(speaking);
      renderMicButton();
      renderPeersList();
    },
    onMicStateChanged: (mic) => {
      state.micActive = Boolean(mic?.active);
      state.micMuted = Boolean(mic?.muted);
      state.micPending = Boolean(mic?.pending);
      state.localSpeaking = Boolean(mic?.speaking);
      renderMicButton();
      renderPeersList();
    },
    onRemoteVideoTrack: (peerId, _peerName, stream) => {
      state.hasRemoteVideo = true;
      if (dom.video) {
        if (dom.video.srcObject !== stream || videoPeerId !== peerId) {
          dom.video.srcObject = stream;
          resetVideoStats(peerId);
        }
        const playRes = dom.video.play();
        if (playRes && typeof playRes.catch === 'function') {
          playRes.catch((err) => {
            if (err?.name === 'NotAllowedError') {
              setAutoplayBlockedUi(true);
            }
          });
        }
      }
      renderPeersList();
      renderStageOverlays();
    },
    onRemoteVideoRemoved: (peerId) => {
      if (peerId === videoPeerId) resetVideoStats();
      const remaining = client ? client.getRemoteStreams() : [];
      state.hasRemoteVideo = remaining.length > 0;
      if (!state.hasRemoteVideo && dom.video) {
        dom.video.srcObject = null;
      }
      renderPeersList();
      renderStageOverlays();
    },
    onRemoteStreamsChanged: (streams) => {
      state.hasRemoteVideo = Array.isArray(streams) && streams.length > 0;
      renderPeersList();
      renderStageOverlays();
    },
    onAutoplayBlocked: (blocked) => {
      setAutoplayBlockedUi(blocked);
    },
    onNativeStats: (peerId, message) => {
      enginePanel.update(peerId, message);
      if (peerId === videoPeerId) renderVideoStats();
    },
    onPeerStats: (peerId, _peerName, stats) => {
      const selected = videoPeerId || client?.roomOwnerPeerId;
      if (!stats || (selected && peerId !== selected)) return;
      latestStats = stats;
      state.route = stats.route || state.route;
      state.codec = stats.codec || '';
      state.rttMs = stats.rttMs ?? 0;
      renderRouteBadge();
    },
    onRelayEscalated: (_peerId, name) => {
      showToast(`P2P direto com ${name} demorou — tentando rota Relay...`);
    },
    onRelayFailed: () => showToast('Não foi possível iniciar o relay. Tentando de novo…', true),
    onP2pBlockedNoTurn: (_peerId, name) => {
      showToast(`Sem conexão direta com ${name}. Tentando de novo…`, true);
    },
    onChatMessage: (author, text, peerId) => {
      appendChatMessage(author, text, false, dom.chatLog,peerId);
      if (isMobileDrawerMode() && !state.drawerOpen) {
        state.unreadCount += 1;
        updateUnreadBadge();
      }
    },
    onKamiMessage: (author, text) => appendChatMessage(author, text, false, dom.kamiLog),
    onKamiTyping: active => { dom.kamiTyping.textContent = active ? 'Kami está escrevendo…' : ''; },
    onKamiContext: showKamiContext,
    onPrivacyCurtain: (peerId, active, targetTitle) => {
      state.curtainActive = Boolean(active);
      sampleVideoFrames();
      state.curtainTitle = String(targetTitle || '').slice(0, 80);
      state.curtainPeerId = active ? peerId : null;
      renderStageOverlays();
    },
    onWatchPartyMessage: (msg) => {
      handleWatchPartyMessage(msg);
    },
    onLaserPing: (ping,peerId) => {
      state.laserReceivedCount += 1;
      pushLaserPing({
        xNorm: ping.xNorm,
        peerId,
        yNorm: ping.yNorm,
        color: ping.color,
        author: ping.author,
      });
    },
  });

  applyAudioMix();
  client.join({
    roomCode: code,
    displayName,
    brokers: resolveActiveBrokers(),
  });
  socialRoom = mountSocialRoom({
    desktop:false,
    videoActive:()=>state.hasRemoteVideo||state.wpActive,
    kind:()=>state.wpActive?'cinema':(client?.peers.get(videoPeerId)?.remoteProfile||'coop'),
    busy:()=>Boolean(state.hasRemoteVideo||state.wpActive||dom.stage.classList.contains('pad-playing')),
    stage: dom.stage,
    computeVideoContentRect,
    getVideo: () => state.wpActive || (state.hasRemoteVideo && !state.curtainActive)
      ? getActiveVideoEl() : null,
    getFit: () => 'contain',
    getCrop: () => state.wpActive ? null : client?.peers.get(videoPeerId)?.remoteAdaptiveCrop,
    getClient: () => client,
    getTitle: () => state.wpActive?state.wpTitle:client?.peers.get(videoPeerId)?.studioTitle||'',
    isHost: () => false,
    isQuiet: () => state.outputMuted || state.streamMuted || state.volumePct === 0,
    isEco: () => Boolean(navigator.connection?.saveData),
    isInputCaptured: () => state.laserActive || dom.stage.classList.contains('pad-playing'),
    notify: text => showToast(text),
    announce: text => appendChatMessage('Sala', text, true),
  });
  // Gesto do usuário no botão "Entrar na Sala" já desbloqueia AudioContext!
  client.unlockAudio().catch(() => {});
  if (dom.joinMic.checked) {
    dom.joinMic.checked = false;
    toggleGuestMic();
  }

  renderPeersList();
  renderRouteBadge();
  renderMicButton();
  renderStageOverlays();
  resizeLaserCanvas();
  return true;
}

function leaveRoom() {
  clearSocialRoom();
  dom.audioDialog.close();
  dom.videoStats?.close();
  enginePanel.clear();
  resetVideoStats();
  guestPad.reset();
  if (client) {
    client.leave();
    client = null;
  }
  stopWatchPartyUi();
  resetGuestChats();
  clearLaserOverlay();
  setLaserActive(false);
  setDrawerOpen(false);

  if (dom.video) {
    dom.video.srcObject = null;
  }

  state.view = 'join';
  state.wssConnected = false;
  state.wssBrokerCount = 0;
  state.route = 'connecting';
  state.codec = '';
  state.rttMs = 0;
  state.hasRemoteVideo = false;
  state.micActive = false;
  state.micMuted = true;
  state.micPending = false;
  state.localSpeaking = false;
  state.curtainActive = false;
  state.curtainTitle = '';
  state.curtainPeerId = null;
  state.autoplayBlocked = false;
  state.unreadCount = 0;
  updateUnreadBadge();

  if (dom.roomView) dom.roomView.classList.add('hidden');
  if (dom.joinView) dom.joinView.classList.remove('hidden');
  syncAmbientFx();
}

// -------------------- Eventos & Inicialização --------------------

function inspectInitialUrl() {
  const hashCode = parseGuestRoomCodeFromHash(window.location.hash);
  const params = new URLSearchParams(window.location.search);
  const hasQueryCode = params.has('code') || params.has('room') || params.has('sala');

  if (hashCode && dom.codeInput) {
    dom.codeInput.value = hashCode;
  }

  if (hasQueryCode) {
    setJoinNotice(
      'Por segurança, o código da sala não é lido da ?query — use o link com #CODIGO no final ou digite abaixo.',
      true,
    );
  } else if (!hashCode) {
    setJoinNotice('Abra um link completo com #CODIGO ou digite o código de 6 caracteres enviado pelo Host.', false);
  } else {
    setJoinNotice('');
  }
}

function bindEvents() {
  dom.routeBadge?.addEventListener('click', () => {
    if (!dom.videoStats?.showModal) return;
    guestPad.pause();
    dom.videoStats.showModal();
    renderVideoStats();
  });
  dom.videoStats?.addEventListener('click', event => {
    if (event.target === dom.videoStats) dom.videoStats.close();
  });
  if (dom.joinInstallerLink && DEFAULT_INSTALLER_DOWNLOAD_URL) {
    dom.joinInstallerLink.href = DEFAULT_INSTALLER_DOWNLOAD_URL;
  }

  if (dom.codeInput) {
    dom.codeInput.addEventListener('input', () => {
      const cleaned = normalizeRoomCode(dom.codeInput.value).slice(0, 6);
      if (dom.codeInput.value !== cleaned) {
        dom.codeInput.value = cleaned;
      }
      if (isValidRoomCode(cleaned)) {
        setJoinNotice('');
      }
    });
  }

  if (dom.joinForm) {
    dom.joinForm.addEventListener('submit', (e) => {
      e.preventDefault();
      enterRoom(dom.codeInput?.value || '', dom.nameInput?.value || 'Convidado');
    });
  }

  dom.joinThemeBtn?.addEventListener('click', toggleGuestTheme);
  dom.roomThemeBtn?.addEventListener('click', toggleGuestTheme);

  dom.leaveBtn?.addEventListener('click', () => {
    leaveRoom();
    showToast('Você saiu da sala.');
  });

  dom.audioBtn.addEventListener('click', () => {
    guestPad.pause();
    dom.audioDialog.showModal();
  });
  dom.audioDialog.addEventListener('click', event => {
    if (event.target !== dom.audioDialog) return;
    const rect = dom.audioDialog.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right ||
        event.clientY < rect.top || event.clientY > rect.bottom) dom.audioDialog.close();
  });
  dom.micBtn.addEventListener('click', toggleGuestMic);
  dom.micToggle.addEventListener('click', toggleGuestMic);
  for (const [slider, key] of [[dom.volumeRange, 'volumePct'], [dom.voiceRange, 'voicePct']]) {
    slider.addEventListener('input', () => {
      state[key] = Number(slider.value);
      applyAudioMix(true);
    });
  }
  for (const [button, key] of [[dom.streamMute, 'streamMuted'], [dom.voiceMute, 'voicesMuted']]) {
    button.addEventListener('click', () => {
      state[key] = !state[key];
      applyAudioMix(true);
    });
  }
  dom.streamBoost.addEventListener('change', () => {
    state.streamBoost = dom.streamBoost.checked;
    applyAudioMix(true);
  });
  dom.outputMute.addEventListener('change', () => {
    state.outputMuted = dom.outputMute.checked;
    applyAudioMix(true);
  });

  if (dom.unlockAudioBtn) {
    dom.unlockAudioBtn.addEventListener('click', async () => {
      if (client) {
        await client.unlockAudio();
      }
      if (dom.video && dom.video.srcObject) {
        dom.video.play().catch(() => {});
      }
      if (state.wpActive && dom.wpVideo && dom.wpVideo.src) {
        dom.wpVideo.play().catch(() => {});
      }
      setAutoplayBlockedUi(false);
      showToast(state.outputMuted ? 'Saída silenciada em Áudio.' : 'Som da sala ativado!');
    });
  }

  if (dom.laserBtn) {
    dom.laserBtn.addEventListener('click', () => {
      setLaserActive(!state.laserActive);
      if (state.laserActive) {
        showToast('Apontador Laser ativo — clique ou toque no vídeo para marcar.');
      }
    });
  }

  if (dom.laserColor) {
    dom.laserColor.addEventListener('change', () => {
      state.laserColor = sanitizeLaserColor(dom.laserColor.value);
    });
  }

  if (dom.laserCanvas) {
    dom.laserCanvas.addEventListener('pointerdown', (e) => {
      if (!state.laserActive || state.view !== 'room') return;
      e.preventDefault();
      const videoEl = getActiveVideoEl();
      let pt = mapClientPointToTacticalNorm(videoEl, e.clientX, e.clientY, 'contain');
      if (!pt && dom.stage) {
        const box = dom.stage.getBoundingClientRect();
        if (box.width > 0 && box.height > 0) {
          pt = {
            x: Math.max(0, Math.min(1, (e.clientX - box.left) / box.width)),
            y: Math.max(0, Math.min(1, (e.clientY - box.top) / box.height)),
          };
        }
      }
      if (!pt) return;
      client?.sendLaserPing(pt.x, pt.y, state.laserColor);
      pushLaserPing({
        xNorm: pt.x,
        yNorm: pt.y,
        color: state.laserColor,
        author: state.displayName,
      });
    });
  }

  if (dom.fullscreenBtn) {
    dom.fullscreenBtn.addEventListener('click', async () => {
      const target = dom.stageWrap || document.documentElement;
      try {
        if (document.fullscreenElement) {
          await document.exitFullscreen();
        } else if (typeof target.requestFullscreen === 'function') {
          await target.requestFullscreen();
        } else if (dom.video && typeof dom.video.webkitEnterFullscreen === 'function') {
          dom.video.webkitEnterFullscreen();
        }
      } catch {
        showToast('Tela cheia não suportada neste navegador.');
      }
    });
  }

  dom.generalTab.addEventListener('click', () => selectKamiChannel(false));
  const kamiFontKey = 'kamihub-guest-kami-font-size';
  try { setKamiFont(Number(localStorage.getItem(kamiFontKey))); } catch { setKamiFont(18); }
  dom.kamiFont.addEventListener('input', () => {
    setKamiFont(dom.kamiFont.valueAsNumber);
    try { localStorage.setItem(kamiFontKey, dom.kamiFont.value); } catch {}
  });
  dom.kamiTab.addEventListener('click', () => selectKamiChannel(true));
  dom.kamiForm.addEventListener('submit', e => {
    e.preventDefault();
    const text = dom.kamiInput.value.trim();
    if (!text) return;
    if (client?.sendKami(text)) dom.kamiInput.value = '';
    else showToast('Aguarde a conexão com o host para consultar a Kami.', true);
  });
  if (dom.chatForm) {
    dom.chatForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const text = String(dom.chatInput?.value || '').trim().slice(0, 400);
      if (!text || !client) return;
      if (/^@kami\b/i.test(text)) {
        selectKamiChannel(true);
        const question = text.replace(/^@kami\b[,:]?\s*/i, '');
        dom.kamiInput.value = question;
        dom.chatInput.value = '';
        if (question) dom.kamiForm.requestSubmit();
        dom.kamiInput.focus();
        return;
      }
      const sent = client.sendChat(text);
      if (sent) {
        appendChatMessage(state.displayName, text, false, dom.chatLog,'self');
        if (dom.chatInput) dom.chatInput.value = '';
      }
    });
  }

  dom.drawerToggleBtn?.addEventListener('click', () => setDrawerOpen(!state.drawerOpen));
  dom.drawerCloseBtn?.addEventListener('click', () => setDrawerOpen(false));
  dom.drawerBackdrop?.addEventListener('click', () => setDrawerOpen(false));

  if (dom.installerDismissBtn && dom.installerBanner) {
    try {
      if (sessionStorage.getItem(INSTALLER_DISMISS_KEY) === '1') {
        dom.installerBanner.classList.add('hidden');
      }
    } catch {}
    dom.installerDismissBtn.addEventListener('click', () => {
      dom.installerBanner.classList.add('hidden');
      try {
        sessionStorage.setItem(INSTALLER_DISMISS_KEY, '1');
      } catch {}
    });
  }

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (state.drawerOpen) {
        setDrawerOpen(false);
        return;
      }
      if (state.laserActive) {
        setLaserActive(false);
      }
    }
  });

  window.addEventListener('hashchange', () => {
    if (state.view !== 'join') return;
    const hashCode = parseGuestRoomCodeFromHash(window.location.hash);
    if (hashCode && dom.codeInput) {
      dom.codeInput.value = hashCode;
      setJoinNotice('');
    }
  });

  window.addEventListener('resize', () => {
    if (!isMobileDrawerMode() && state.drawerOpen) {
      setDrawerOpen(false);
    }
    updateUnreadBadge();
    resizeLaserCanvas();
    if (shouldRunAmbientFx()) {
      stopAmbientFx();
      syncAmbientFx();
    }
  });

  if (typeof ResizeObserver !== 'undefined' && dom.stage) {
    const ro = new ResizeObserver(() => resizeLaserCanvas());
    ro.observe(dom.stage);
  }

  document.addEventListener('visibilitychange', () => {
    sampleVideoFrames();
    syncAmbientFx();
  });

  if (reducedMotionMq && typeof reducedMotionMq.addEventListener === 'function') {
    reducedMotionMq.addEventListener('change', () => syncAmbientFx());
  }

  const cleanupOnUnload = () => {
    try {
      clearSocialRoom();
      stopFrameSamples?.();
      guestPad.reset();
      client?.leave();
    } catch {}
  };
  window.addEventListener('beforeunload', cleanupOnUnload);
  window.addEventListener('pagehide', cleanupOnUnload);
}

// -------------------- Snapshot Somente Leitura para Diagnóstico / E2E --------------------

function buildDiagnosticSnapshot() {
  const peers = client
    ? client.getPeers().map((p) => ({
        id: p.id,
        name: p.name,
        route: p.route,
        speaking: Boolean(p.speaking),
        hasVideo: Boolean(p.hasVideo),
      }))
    : [];
  return Object.freeze({
    view: state.view,
    roomCode: state.roomCode,
    clientPlatform: state.clientPlatform,
    wssConnected: Boolean(state.wssConnected),
    peerCount: peers.length,
    peers: Object.freeze(peers),
    route: state.route,
    codec: state.codec,
    volumePct: state.volumePct,
    micActive: Boolean(state.micActive),
    micMuted: state.micMuted,
    laserActive: Boolean(state.laserActive),
    laserReceivedCount: state.laserReceivedCount,
    curtainActive: Boolean(state.curtainActive),
    curtainTitle: state.curtainTitle,
    wpActive: Boolean(state.wpActive),
    wpUrl: state.wpUrl,
    chatCount: state.chatCount,
    autoplayBlocked: Boolean(state.autoplayBlocked),
  });
}

const guestDiagnosticProxy = {};
Object.defineProperties(guestDiagnosticProxy, {
  view: { get: () => state.view, enumerable: true },
  roomCode: { get: () => state.roomCode, enumerable: true },
  clientPlatform: { get: () => state.clientPlatform, enumerable: true },
  wssConnected: { get: () => Boolean(state.wssConnected), enumerable: true },
  peerCount: { get: () => (client ? client.getPeers().length : 0), enumerable: true },
  peers: { get: () => buildDiagnosticSnapshot().peers, enumerable: true },
  route: { get: () => state.route, enumerable: true },
  codec: { get: () => state.codec, enumerable: true },
  volumePct: { get: () => state.volumePct, enumerable: true },
  micActive: { get: () => Boolean(state.micActive), enumerable: true },
  micMuted: { get: () => state.micMuted, enumerable: true },
  laserActive: { get: () => Boolean(state.laserActive), enumerable: true },
  laserReceivedCount: { get: () => state.laserReceivedCount, enumerable: true },
  curtainActive: { get: () => Boolean(state.curtainActive), enumerable: true },
  curtainTitle: { get: () => state.curtainTitle, enumerable: true },
  wpActive: { get: () => Boolean(state.wpActive), enumerable: true },
  wpUrl: { get: () => state.wpUrl, enumerable: true },
  chatCount: { get: () => state.chatCount, enumerable: true },
  autoplayBlocked: { get: () => Boolean(state.autoplayBlocked), enumerable: true },
  getSnapshot: { value: buildDiagnosticSnapshot, enumerable: true },
});
Object.freeze(guestDiagnosticProxy);
window.__KAMIHUB_GUEST_TEST__ = guestDiagnosticProxy;

// -------------------- Boot --------------------

syncThemeButtons();
dom.joinMic.checked = false;
inspectInitialUrl();
bindEvents();
syncAmbientFx();
