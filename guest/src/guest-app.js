import { mountStageMedia } from './stage-media-session.js?v=199';
import { createStageMediaTray } from './stage-media-tray.js?v=199';
import { createTacticalOverlay, bindTacticalPointer, LASER_HEX, mountLaserPalette } from './tactical-overlay.js?v=199';
import { bindTacticalKeys } from './tactical-keys.js?v=199';
import { sendTactical } from './tactical-control.js?v=199';
import { createAvatarElement, AVATAR_CATALOG, normalizeAvatarId, resolveChatAvatar } from './profile-avatar.js?v=199';
import { localRenderDelay } from './video-receiver.js?v=199';
import { createNativeStatsPanel } from './native-stats.js?v=199';
import { createKamiPortrait, renderKamiTyping } from './kami-portrait.js?v=199';
import { blake3Hex } from './blake3-lite.js?v=199';
import { drawTip } from './gacha-cosmetics.js?v=199';
// KamiHub Desktop v0.7.5 — Controlador do Cliente Estático Web/Mobile (`web-guest/`)
// Segurança: código de sala lido EXCLUSIVAMENTE de `window.location.hash` (`#CODIGO`),
// renderização DOM segura usando estritamente `textContent` e `document.createElement`.

import {
  DEFAULT_INSTALLER_DOWNLOAD_URL,
  isValidRoomCode,
  normalizeRoomCode,
  parseGuestRoomCodeFromHash,
} from './kh02-protocol.js?v=199';
import {
  DEFAULT_WSS_BROKERS,
  resolveLoopbackBrokerOverride,
} from './mqtt-wss.js?v=199';
import {
  GuestWebRtcClient,
  computeVideoContentRect,
  detectGuestCapabilities,
  stripSubtitleHtml,
  validateWatchPartyUrl,
} from './guest-webrtc.js?v=199';
import { mountSocialRoom } from './social-room.js?v=199';
import { bindGuestPad } from './guest-pad.js?v=199';
import { createRemoteDesk } from './remote-desk.js?v=199';
import { mountMobileContacts } from './mobile-contacts.js?v=199';
import { createWasdTouch } from './wasd-touch.js?v=199';
import { createSplitCropController } from './split-crop.js?v=199';
import { createViewerEnhancer } from './viewer-enhancer.js?v=199';
import { createPerfHud } from './perf-hud.js?v=199';
import { createWakeOledGuard } from './wake-oled.js?v=199';
import { createHudLoupe } from './hud-loupe.js?v=199';
import { createNetworkProfileController } from './network-profile.js?v=199';
import { recoverAndroidRoom } from './android-recovery.js?v=199';
import { mountGuestProfile, saveCanvas } from './guest-profile.js?v=199';
import { mountGuestCinema } from './guest-cinema.js?v=199';
import { createGameAutoProfile } from './game-auto-profile.js?v=199';
import { createPocketLock } from './pocket-lock.js?v=199';
import { createNatDoctor } from './nat-doctor.js?v=199';
import {
  createFriendsPresence,
  getOrCreateGuestFriendCode,
  readAppearOffline,
  writeAppearOffline,
  showIncomingInviteToast,
} from './friends-presence.js?v=199';

import { climateById, climateSettings, decodeClimate, encodeClimate } from './climates.js?v=199';
import { createClimateStage, weeklyClock, watchGames, watchVideo } from './climate-stage.js?v=199';
import { createClimateGallery } from './climate-gallery.js?v=199';

const THEME_STORAGE_KEY = 'kamihub-guest-theme';
const INSTALLER_DISMISS_KEY = 'kamihub-guest-installer-dismissed';

const dom = {
  joinView: document.getElementById('guest-join-view'),
  joinForm: document.getElementById('guest-join-form'),
  joinNotice: document.getElementById('guest-join-notice'),
  codeInput: document.getElementById('guest-code-input'),
  nameInput: document.getElementById('guest-name-input'),
  avatarInput: document.getElementById('guest-avatar'),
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
  drawBtn: document.getElementById('guest-draw-btn'),
  textBtn: document.getElementById('guest-text-btn'),
  laserBtn: document.getElementById('guest-laser-btn'),
  laserColor: document.getElementById('guest-laser-color'),
  mediaBtn: document.getElementById('guest-media-btn'),
  viewerFxBtn: document.getElementById('guest-viewer-fx-btn'),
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
let clipboardStage = null;
let socialRoom = null;
let mobileContacts = null;
let toastTimer = 0;
let videoPeerId = null;
let latestStats = null;
const enginePanel = createNativeStatsPanel(document.getElementById('guest-engine-panel'));
let stopFrameSamples = null;
let kamiBoxOpen = false;
let androidUi, boxVideo = false;
let androidRoom = null;
let cinema;
let suspendedControlMode = null;
let hostInterrupted = false;
if (location.origin === 'https://appassets.androidplatform.net' && window === window.top &&
    location.pathname === '/guest/index.html' && typeof window.KamiAndroid?.postMessage === 'function') {
  // onPageFinished pode ocorrer enquanto o módulo local ainda está carregando.
  // Guardar apenas o primeiro contato nativo. A ponte faz a validação completa.
  let hello;
  const early = event => {
    if (event.isTrusted && event.source === null && typeof event.data === 'string' &&
        /^kh2\|[a-f0-9]{32}\|hello$/.test(event.data)) hello = event;
  };
  window.addEventListener('message', early);
  try {
    const { bindAndroidRoom } = await import('./android-room.js?v=199');
    androidRoom = bindAndroidRoom({
      stage: dom.stage,
      flags: () => ({
        mic: state.micActive && !state.micMuted && !state.micPending,
        video: state.hasRemoteVideo,
        watch: state.wpActive,
        box: kamiBoxOpen && !boxVideo,
      }),
      onMic: setAndroidMic,
      onLeave: leaveRoom,
      onPad: down => guestPad.androidButtonB(down),
      hello,
    });
  } finally {
    window.removeEventListener('message', early);
  }
}
// Durante o jogo o controle ocupa toda a tela e cobre a barra inferior.
const padMediaButton = dom.mediaBtn.cloneNode(true);
padMediaButton.id = 'guest-pad-media-btn';
padMediaButton.className = 'guest-media-btn pad-btn';
const guestPad = bindGuestPad({
  stage: dom.stage,
  mediaButton: padMediaButton,
  onMotion: androidRoom ? () => androidUi?.toggleMotion() : null,
  onAndroidRumble: androidRoom?.rumble,
  button: document.getElementById('guest-pad-btn'),
  getClient: () => client,
  notify: showToast,
  onOpen() {
    clipboardStage?.dismiss();
    remoteDesk?.setActive(false);
    wasdTouch?.setActive(false);
    setLaserActive(false);
    setDrawerOpen(false);
    dom.toast?.classList.add('hidden');
  },
});

const getBaseCrop = () => (state.wpActive ? null : client?.peers.get(videoPeerId)?.remoteAdaptiveCrop || null);
const splitCrop = createSplitCropController({
  stage: dom.stage,
  getVideo: () => (state.wpActive ? null : dom.video),
  getBaseCrop,
  onChange: () => {
    resizeLaserCanvas();
    socialRoom?.refresh();
    clipboardStage?.sync();
  },
  notify: showToast,
});
const getEffectiveCrop = () => splitCrop.getEffectiveCrop();
const viewerEnhancer = createViewerEnhancer({
  getTargetVideos: () => [dom.video, dom.wpVideo].filter(Boolean),
  notify: showToast,
});
const perfHud = createPerfHud({ stage: dom.stage });
let webNetCtrl = null;
let hudLoupe = null;
let guestGameAutoProfile = null;
let pocketLock = null;
let guestNatDoctor = null;
let guestFriendsPresence = null;
let guestPendingRequests = [];
const myGuestFriendCode = getOrCreateGuestFriendCode();
try {
  hudLoupe = createHudLoupe({
    stageEl: dom.stage,
    getVideoEl: () => (state.wpActive ? dom.wpVideo : state.hasRemoteVideo && !state.curtainActive ? dom.video : null),
    notify: showToast,
  });
} catch {}

const wasdBtn = document.getElementById('guest-wasd-btn');
const wasdTouch = createWasdTouch({
  stage: dom.stage,
  getVideo: () => (state.wpActive ? null : dom.video),
  getFitMode: () => getFrameFit(),
  getCropRect: getEffectiveCrop,
  getClient: () => client,
  onActiveChanged(isOn) {
    if (wasdBtn) {
      wasdBtn.setAttribute('aria-pressed', String(Boolean(isOn)));
      wasdBtn.classList.toggle('is-active', Boolean(isOn));
    }
    if (isOn) {
      clipboardStage?.dismiss();
      remoteDesk?.setActive(false);
      setLaserActive(false);
      guestPad.pause();
      setDrawerOpen(false);
      androidUi?.frame.setClean?.();
    }
    wakeOled?.sync();
  },
  showToast,
});

const remoteDesk = createRemoteDesk({
  stage: dom.stage,
  getVideo: () => (state.wpActive ? null : dom.video),
  getFitMode: () => getFrameFit(),
  getCropRect: getEffectiveCrop,
  getClient: () => client,
  toggleBtn: document.getElementById('guest-remote-desk-btn'),
  personalBtns: [
    document.getElementById('guest-personal-btn'),
    document.getElementById('guest-waiting-personal-btn'),
  ],
  waitingPersonalWrap: document.getElementById('guest-waiting-personal'),
  onActiveChanged(isOn) {
    if (isOn) {
      clipboardStage?.dismiss();
      wasdTouch?.setActive(false);
      setLaserActive(false);
      guestPad.pause();
      setDrawerOpen(false);
      // Em tela cheia no celular, limpa o dock da sala automaticamente para o Windows ocupar 100% da tela
      androidUi?.frame.setClean?.();
    }
    wakeOled?.sync();
  },
  showToast,
});

const wakeOled = createWakeOledGuard({
  stage: dom.stage,
  isStreaming: () => state.view === 'room' && (state.hasRemoteVideo || state.wpActive) && !state.curtainActive,
  isHandsOff: () => !dom.stage.classList.contains('pad-playing') && !wasdTouch.isActive() && !remoteDesk.isActive(),
  notify: showToast,
});

// Apontador e desenho compartilham o mesmo espaço de vídeo que o Desktop.
function getActiveVideoEl() {
  if (state.wpActive) return dom.wpVideo;
  return state.hasRemoteVideo && !state.curtainActive ? dom.video : null;
}

const sendAnnotation = msg => client && sendTactical(client,msg);
const getFrameFit = () => androidUi?.frame.fit() || 'contain';
const tactical = createTacticalOverlay({
  getVideoFitMode: getFrameFit,
  canvasEl: dom.laserCanvas, drawTip, getActiveVideoEl,
  getTargetPeerId: () => state.wpActive ? null : videoPeerId,
  getCrop: () => state.wpActive ? null : getEffectiveCrop(),
  getAuthor: () => ({peerId: client?.localPeerId, name: state.displayName}),
  onSendLaser: sendAnnotation, onSendStroke: sendAnnotation, onSendText: sendAnnotation, onBlockedNotice: showToast,
});
function resizeLaserCanvas() { tactical.resize(); }
function clearLaserOverlay() { tactical.clearAll(false); }

// -------------------- Clima 16-bit Leve (pausado durante vídeo ou reduced-motion) --------------------

const reducedMotionMq =
  typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
function guestAgenda() {
  const url = new URLSearchParams(location.search);
  const fixed = url.get('clima');
  if (climateById(fixed)) return climateSettings({mode:'fixed', fixed});
  if (/^(?:terror|natal)$/.test(url.get('tema')) || /^[0-6]$/.test(url.get('dia'))) {
    return climateSettings({mode:'fixed', fixed:document.documentElement.dataset.tema === 'terror' ? 'terror' : 'natal-classico'});
  }
  try {
    const token = localStorage.getItem(THEME_STORAGE_KEY) || sessionStorage.getItem(THEME_STORAGE_KEY);
    if (token === 'natal' || token === 'terror') {
      return climateSettings({mode:'fixed', fixed:token === 'terror' ? 'terror' : 'natal-classico'});
    }
    return decodeClimate(token) || climateSettings();
  } catch { return climateSettings(); }
}

let agenda = guestAgenda();
let gamesOpen = false;
let videoPlaying = false;
let unfocused = false;
const renderClimate = createClimateStage();
const schedule = weeklyClock(refreshGuestDay);
const gallery = createClimateGallery({
  getSettings:() => agenda,
  onChange:patch => {
    agenda = climateSettings({...agenda, ...patch});
    try { localStorage.setItem(THEME_STORAGE_KEY, encodeClimate(agenda)); } catch {}
    syncThemeButtons();
    syncAmbientFx();
  },
});

function refreshGuestDay() {
  agenda = climateSettings(agenda);
  syncThemeButtons();
  gallery.sync();
  syncAmbientFx();
}

function syncAmbientFx() {
  cinema?.guard();
  androidRoom?.sync();
  androidUi?.sync();
  const room = state.view === 'room';
  const paused = Boolean(androidUi?.pauseDecor() || document.hidden || document.fullscreenElement || gamesOpen || kamiBoxOpen || videoPlaying || unfocused ||
    document.getElementById('profile-dialog')?.open || document.getElementById('guest-cinema')?.open ||
    (room && (state.hasRemoteVideo || state.wpActive || dom.stage.classList.contains('pad-playing') ||
      dom.stageWrap.classList.contains('is-stage-expanded'))));
  const root = document.documentElement;
  if (root.dataset.weatherPaused !== String(paused)) root.dataset.weatherPaused = String(paused);
  if (!paused && root.dataset.calendarDay !== String(new Date().getDay())) {
    agenda = climateSettings(agenda);
    syncThemeButtons();
    gallery.sync();
  }
  schedule(!paused && agenda.mode === 'weekly');
  renderClimate({id:agenda.active, level:agenda.intensity, paused, still:reducedMotionMq?.matches,
    parent:room ? dom.stage : document.querySelector('.guest-bg-fx')});
}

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

let mediaNoticeTimer;
function mediaNotice(message) {
  const tray = document.getElementById('stage-media-tray');
  const status = document.getElementById('guest-media-status') || document.createElement('div');
  status.id = 'guest-media-status';
  status.setAttribute('role','status');
  status.textContent = message;
  (tray && !tray.hidden ? tray : dom.stage).append(status);
  clearTimeout(mediaNoticeTimer);
  mediaNoticeTimer = setTimeout(() => status.remove(), 3500);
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
  const scene = climateById(agenda.active);
  const root = document.documentElement;
  root.dataset.tema = scene.id === 'terror' ? 'terror' : 'natal';
  delete root.dataset.dia;
  root.dataset.calendarDay = String(new Date().getDay());
  root.dataset.clima = scene.id;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', scene.bg);
  for (const button of [dom.joinThemeBtn, dom.roomThemeBtn]) {
    if (!button) continue;
    button.title = 'Escolher clima · ' + scene.title;
    button.setAttribute('aria-label', button.title);
    button.setAttribute('aria-haspopup', 'dialog');
    button.textContent = 'Climas';
  }
}

function toggleGuestTheme() {
  gallery.open();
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
  if (next) clipboardStage?.dismiss();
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

function prepareGuestAvatars() {
  const select = dom.avatarInput;
  if (!select) return;
  const preview = document.getElementById('guest-avatar-preview');
  const groups = new Map();
  const categories = { fofos: 'Fofos', pessoas: 'Pessoas', natal: 'Natal', terror: 'Terror' };
  for (const { id, label, category } of AVATAR_CATALOG) {
    if (!groups.has(category)) {
      const group = document.createElement('optgroup');
      group.label = categories[category];
      select.append(group);
      groups.set(category, group);
    }
    const option = document.createElement('option');
    option.value = id;
    option.textContent = label;
    groups.get(category).append(option);
  }
  const key = 'kamihub.guest.avatar';
  let saved;
  try { saved = localStorage.getItem(key); } catch { /* Navegação privada. */ }
  select.value = normalizeAvatarId(saved);
  const render = () => preview?.replaceChildren(createAvatarElement(select.value, 26));
  select.addEventListener('change', () => {
    render();
    try { localStorage.setItem(key, select.value); } catch { /* Vale só nesta sessão. */ }
  });
  render();
}

function appendChatMessage(author, text, isSystem = false, log = dom.chatLog, peerId = '', avatarId = '', kami = false) {
  if (!log) return;
  const row = document.createElement('div');
  row.className = isSystem ? 'guest-chat-msg is-system' : 'guest-chat-msg';

  if (isSystem) {
    row.textContent = String(text || '');
  } else {
    const authorEl = document.createElement('strong');
    authorEl.className = 'guest-chat-author';
    if (!kami) authorEl.dataset.ggPeer = peerId;
    authorEl.textContent = `${String(author || 'Amigo')}:`;
    authorEl.prepend(kami
      ? createKamiPortrait(16, 'feliz')
      : createAvatarElement(resolveChatAvatar(client, { peerId, avatarId }), 18));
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
      avatarId: client?.avatarId,
      speaking: Boolean(state.localSpeaking),
      tag: state.micMuted ? 'Mic mudo' : 'Voz',
    },
    ...remotePeers.map((p) => ({
      id: p.id,
      name: p.name,
      avatarId: p.avatarId,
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
    nameEl.prepend(createAvatarElement(item.avatarId, 18));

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
  if (videoPeerId !== peerId) clearLaserOverlay();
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

  // O botão abre os dados completos. Em telas estreitas, reserve a linha
  // para a rota e mantenha latência e codec no nome acessível.
  dom.routeBadge.setAttribute('aria-label', 'Ver dados da transmissão · ' + label.replace(' ▾', ''));
  dom.routeBadge.textContent = window.innerWidth <= 480
    ? (isLive || isRelay ? label.split(' ')[0] : 'Rede') + ' ▾'
    : label;
  dom.routeBadge.classList.toggle('is-live', isLive);
  dom.routeBadge.classList.toggle('is-relay', isRelay);
}

function renderStageOverlays() {
  clipboardStage?.sync();
  socialRoom?.refresh();
  const peers = client?.getPeers() || [];
  const host = peers.find(p => p.id === (videoPeerId || client?.roomOwnerPeerId)) || peers[0];
  // ontrack pode ser chamado antes de existir uma rota de mídia ou um quadro.
  const hasFrame = state.hasRemoteVideo && dom.video?.readyState >= 2;
  const showWaiting = !state.wpActive && (!hasFrame || host?.interrupted);
  if (dom.waitingOverlay) {
    dom.waitingOverlay.classList.toggle('hidden', !showWaiting);
    dom.waitingOverlay.toggleAttribute('data-idle',Boolean(host?.connected && !host.interrupted && !host.streaming &&
      !['waiting','declined'].includes(client?.roomGate.status)));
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

  splitCrop.apply();
  viewerEnhancer.apply();
  wakeOled.sync();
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

// Notificações pedem um estado explícito. Repetir "mutar" nunca inverte
// o microfone, e stopMic cancela até uma permissão ainda pendente.
async function setAndroidMic(enabled) {
  const current = client;
  if (!current || state.view !== 'room') return;
  if (!enabled) {
    if (state.micActive || state.micPending) current.stopMic();
    return;
  }
  if (state.micPending || (state.micActive && !state.micMuted)) return;
  try {
    await current.enableMic();
  } catch {
    if (client === current) {
      dom.micState.textContent = 'Sem acesso ao microfone';
      showToast('Microfone indisponível. Confira a permissão do KamiHub no Android.', true);
    }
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

let tacticalKeys;
function setLaserActive(tool) {
  tacticalKeys?.cancel();
  const active = tactical.setTool(tool || 'none');
  state.laserActive = active !== 'none';
  if (state.laserActive) clipboardStage?.dismiss();
  if (state.laserActive) remoteDesk?.setActive(false);
  if (state.laserActive) wasdTouch?.setActive(false);
  if (state.laserActive) guestPad.pause();
  for (const [button,mode] of [[dom.laserBtn,'laser'],[dom.drawBtn,'draw'],[dom.textBtn,'text']]) {
    if (!button) continue;
    button.setAttribute('aria-pressed', String(active === mode));
    button.classList.toggle('is-active', active === mode);
  }
  dom.laserCanvas.classList.toggle('is-laser-active', state.laserActive);
  androidUi?.frame.sync();
}

function setAutoplayBlockedUi(blocked) {
  state.autoplayBlocked = Boolean(blocked);
  renderStageOverlays();
}

// -------------------- Watch-Party (URL ou cópia local) --------------------

function stopWatchPartyUi() {
  cinema.reset();
  if (state.wpActive) clearLaserOverlay();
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
    if (state.hasRemoteVideo) return;
    const local = msg.mode === 'local' && !msg.url;
    const check = local ? {ok:true,url:''} : validateWatchPartyUrl(msg.url);
    if (!check.ok) return;

    if (!state.wpActive) clearLaserOverlay();
    state.wpActive = true;
    sampleVideoFrames();
    guestPad.setBlocked(true);
    state.wpUrl = check.url;
    state.wpTitle = String(msg.title || 'Watch-Party').slice(0, 80);
    cinema.begin(msg, local);

    if (dom.video) dom.video.classList.add('hidden');
    if (dom.wpVideo) {
      dom.wpVideo.classList.remove('hidden');
      dom.wpVideo.playbackRate = 1.0;
      applyAudioMix();
      if (local) {
        cinema.caption('');
        renderStageOverlays();
        return;
      }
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
    if (!state.wpActive || !dom.wpVideo || cinema.hold(msg)) return;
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
      cinema.caption(stripSubtitleHtml(msg.caption.slice(0,2000)));
    }
  }
}

// -------------------- Sessão WebRTC + KH02 --------------------

function resolveActiveBrokers() {
  const loopbackOverride = resolveLoopbackBrokerOverride(window.location);
  return loopbackOverride ? [loopbackOverride] : [...DEFAULT_WSS_BROKERS];
}

// Só a recarga da mesma aba que estava no auditório pode pular o formulário.
// O marcador não concede lugar, microfone ou permissões. A máquina do controle
// ainda precisa autenticar a sessão com o desafio privado enviado pelo dono.
const boxReloadKey = 'kamibox-v1:reload';
function rememberBoxReload() {
  if (!kamiBoxOpen || state.view !== 'room' || !state.roomCode) return;
  try {
    sessionStorage.setItem(boxReloadKey, JSON.stringify({
      at:Date.now(), room:blake3Hex(state.roomCode), name:state.displayName,
      avatar:normalizeAvatarId(dom.avatarInput?.value)
    }));
  } catch { /* Navegação privada. O formulário continua disponível. */ }
}
function restoreBoxReload() {
  let marker;
  try {
    const raw = sessionStorage.getItem(boxReloadKey);
    if (!raw) return;
    sessionStorage.removeItem(boxReloadKey);
    marker = JSON.parse(raw);
  } catch { return; }
  const code = parseGuestRoomCodeFromHash(window.location.hash);
  const age = Date.now() - marker?.at;
  if (performance.getEntriesByType('navigation')[0]?.type !== 'reload' ||
      !code || !Number.isSafeInteger(marker?.at) || age < 0 || age > 60000 ||
      marker.room !== blake3Hex(code) || typeof marker.name !== 'string') return;
  dom.joinMic.checked = false;
  if (dom.avatarInput) dom.avatarInput.value = normalizeAvatarId(marker.avatar);
  enterRoom(code, marker.name);
}

function clearSocialRoom() {
  clearTimeout(mediaNoticeTimer);
  document.getElementById('guest-media-status')?.remove();
  clipboardStage?.destroy();
  clipboardStage = null;
  socialRoom?.destroy();
  socialRoom = null;
}

function rememberInterruptedControls() {
  if (!client?.peers.get(client.roomOwnerPeerId)?.interrupted) return;
  hostInterrupted = true;
  if (suspendedControlMode) return;
  if (guestPad.isPlaying()) suspendedControlMode = 'pad';
  else if (wasdTouch.isActive()) suspendedControlMode = 'wasd';
  else if (remoteDesk.isActive()) suspendedControlMode = 'desk';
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

  if (androidRoom) client?.stopMic();
  clearSocialRoom();
  if (client) {
    client.leave();
    client = null;
  }
  androidRoom?.leave();

  state.view = 'room';
  state.roomCode = code;
  suspendedControlMode = null;
  hostInterrupted = false;
  state.displayName = displayName;
  dom.nameInput.value = displayName;
  try { localStorage.setItem('kamihub.guest.name', displayName); } catch { /* Navegação privada. */ }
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
  tactical.setPolicy({ laserMuted:false, drawBlocked:false });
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

  const protectedWindows = new Map();
  function syncPrivacyCurtain() {
    const id = client?.focusedRemotePeerId || client?.roomOwnerPeerId;
    const active = protectedWindows.has(id);
    const title = active ? protectedWindows.get(id) : '';
    if (state.curtainPeerId === (active ? id : null) && state.curtainTitle === title) return;
    state.curtainActive = active;
    state.curtainPeerId = active ? id : null;
    state.curtainTitle = title;
    if (active) {
      cinema.discard();
      clearLaserOverlay();
      setLaserActive(false);
      wasdTouch.setActive(false);
    }
    remoteDesk.onPrivacyCurtain(active);
    sampleVideoFrames();
  }

  client = new GuestWebRtcClient({
    onSocial: (peer, topic, payload) => socialRoom?.receive(peer, topic, payload),
    onPeerControlReady: id => {
      if (id === client?.roomOwnerPeerId) {
        androidUi?.remember(state.roomCode);
        const hostPeer = client?.peers.get(id);
        mobileContacts?.setCurrentRoom(state.roomCode, hostPeer?.name || '', hostPeer?.avatarId || '');
        mobileContacts?.recordVisit({
          code: state.roomCode,
          hostName: hostPeer?.name || '',
          avatarId: hostPeer?.avatarId || '',
        });
      }
      socialRoom?.sync(id);
    },
    onStageMedia:event=>clipboardStage?.handle(event),
    onRemoteAdaptiveCrop: () => { splitCrop.apply(); socialRoom?.refresh(); clipboardStage?.sync(); },
    onPadGrant: (grant) => {
      if (!grant) rememberInterruptedControls();
      guestPad.setGrant(grant);
      if (grant && suspendedControlMode === 'pad' && !hostInterrupted) {
        suspendedControlMode = null;
        guestPad.resumeIfPermitted?.();
      } else if (!grant && !hostInterrupted && suspendedControlMode === 'pad') {
        suspendedControlMode = null;
      }
    },
    onInputGrant: (g) => {
      if (!g) rememberInterruptedControls();
      remoteDesk.setInputGrant(g);
      wasdTouch.setInputGrant(g);
      if (wasdBtn) wasdBtn.hidden = !(g?.mouse && g?.keyboard);
      if (!hostInterrupted && (g?.mouse || g?.keyboard)) {
        if (suspendedControlMode === 'wasd' && g.mouse && g.keyboard) {
          suspendedControlMode = null;
          wasdTouch.setActive(true);
        } else if (suspendedControlMode === 'desk') {
          suspendedControlMode = null;
          remoteDesk.setActive(true);
        }
      } else if (!(g?.mouse || g?.keyboard) && !hostInterrupted && (suspendedControlMode === 'wasd' || suspendedControlMode === 'desk')) {
        suspendedControlMode = null;
      }
    },
    onPersonalHostStatus: (_id, avail) => remoteDesk.setPersonalAvailable(avail),
    onPersonalAuthChallengeReply: (_id, msg) => remoteDesk.onPersonalAuthChallengeReply(msg),
    onPersonalAuthResult: (_id, msg) => remoteDesk.onPersonalAuthResult(msg),
    onEntryStatus: () => renderStageOverlays(),
    onConnectionChanged: renderStageOverlays,
    onPeerInterrupted: (id, name, wasConnected) => {
      if (id === videoPeerId) cinema.discard();
      if (id === client?.roomOwnerPeerId && state.wpActive) dom.wpVideo.pause();
      if (id === client?.roomOwnerPeerId) {
        rememberInterruptedControls();
        guestPad.releaseAll?.();
        wasdTouch.releaseAll?.();
        remoteDesk.releaseAll?.();
      }
      renderStageOverlays();
      if (wasConnected) {
        showToast(suspendedControlMode
          ? `Reconectando com ${name} mantendo seu controle pronto…`
          : `Reconectando com ${name}…`);
      }
    },
    onPeerRestored: (id, name) => {
      socialRoom?.sync(id);
      if (id === client?.roomOwnerPeerId) {
        hostInterrupted = false;
        const mode = suspendedControlMode;
        if (mode === 'pad' && guestPad.resumeIfPermitted?.()) {
          suspendedControlMode = null;
          showToast(`Controle retomado automaticamente com ${name}!`);
        } else if (mode === 'wasd' && wasdBtn && !wasdBtn.hidden) {
          suspendedControlMode = null;
          wasdTouch.setActive(true);
          showToast(`Controle WASD retomado com ${name}!`);
        } else if (mode === 'desk' && remoteDesk.hasGrant()) {
          suspendedControlMode = null;
          remoteDesk.setActive(true);
          showToast(`Kami-Control retomado com ${name}!`);
        } else {
          showToast(`Conexão com ${name} estabelecida.`);
        }
      } else {
        showToast(`Conexão com ${name} estabelecida.`);
      }
      renderStageOverlays();
    },
    onStatus: (status) => {
      state.wssConnected = Boolean(status?.connected);
      state.wssBrokerCount = Number(status?.wssConnected) || 0;
      renderRouteBadge();
      renderStageOverlays();
    },
    onPeerJoined: (peerId, name) => {
      if (peerId === client?.roomOwnerPeerId) {
        const hostPeer = client?.peers.get(peerId);
        mobileContacts?.setCurrentRoom(state.roomCode, hostPeer?.name || name || '', hostPeer?.avatarId || '');
      }
      renderPeersList();
      renderRouteBadge();
      renderStageOverlays();
      appendChatMessage('Sistema', `${name} está na sala.`, true);
    },
    onPeerUpdated: () => {
      renderPeersList();
    },
    onPeerLeft: (peerId, name) => {
      if (!client?.roomOwnerPeerId) {
        suspendedControlMode = null;
        hostInterrupted = false;
        remoteDesk.setPersonalAvailable(false);
        if (state.wpActive) stopWatchPartyUi();
      }
      enginePanel.update(peerId, null);
      protectedWindows.delete(peerId);
      syncPrivacyCurtain();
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
      androidRoom?.sync();
  androidUi?.sync();
      renderMicButton();
      renderPeersList();
    },
    onRemoteVideoTrack: (peerId, _peerName, stream) => {
      if (state.wpActive) stopWatchPartyUi();
      state.hasRemoteVideo = true;
      if (dom.video) {
        if (dom.video.srcObject !== stream || videoPeerId !== peerId) {
          cinema.discard();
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
      if (peerId === videoPeerId) cinema.discard();
      if (peerId === videoPeerId) resetVideoStats();
      const remaining = client ? client.getRemoteStreams() : [];
      state.hasRemoteVideo = remaining.length > 0;
      if (!state.hasRemoteVideo && dom.video) {
        if (!state.wpActive) { clearLaserOverlay(); setLaserActive(false); }
        dom.video.srcObject = null;
      }
      renderPeersList();
      renderStageOverlays();
    },
    onRemoteStreamsChanged: (streams) => {
      state.hasRemoteVideo = Array.isArray(streams) && streams.length > 0;
      syncPrivacyCurtain();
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
      perfHud.update(stats);
      renderRouteBadge();
    },
    onRelayEscalated: (_peerId, name) => {
      showToast(`P2P direto com ${name} demorou — tentando rota Relay...`);
    },
    onRelayFailed: () => showToast('Não foi possível iniciar o relay. Tentando de novo…', true),
    onP2pBlockedNoTurn: (_peerId, name) => {
      showToast(`Sem conexão direta com ${name}. Tentando de novo…`, true);
    },
    onChatMessage: (author, text, peerId, avatarId) => {
      appendChatMessage(author, text, false, dom.chatLog, peerId, avatarId);
      if (isMobileDrawerMode() && !state.drawerOpen) {
        state.unreadCount += 1;
        updateUnreadBadge();
      }
    },
    onKamiMessage: (author, text, { peerId, avatarId, kami } = {}) =>
      appendChatMessage(author, text, false, dom.kamiLog, peerId, avatarId, kami),
    onKamiTyping: (active, partialText) => renderKamiTyping(dom.kamiTyping, active, partialText),
    onKamiContext: showKamiContext,
    onPrivacyCurtain: (peerId, active, targetTitle) => {
      if (active) protectedWindows.set(peerId, String(targetTitle || '').slice(0, 80));
      else protectedWindows.delete(peerId);
      syncPrivacyCurtain();
      renderStageOverlays();
    },
    onWatchPartyMessage: (msg, peerId) => {
      if (peerId && peerId === client?.roomOwnerPeerId) handleWatchPartyMessage(msg);
    },
    onLaserPing(ping,peerId) {
      if (getActiveVideoEl() && tactical.handleRemoteLaser(ping,peerId)) state.laserReceivedCount++;
    },
    onDrawStroke(stroke,peerId) {
      if (getActiveVideoEl()) tactical.handleRemoteStroke(stroke,peerId);
    },
    onTacticalText(msg,peerId) {
      if (getActiveVideoEl()) tactical.handleRemoteText(msg,peerId);
    },
    onDrawClear(msg) {
      if (!msg.targetPeerId || msg.targetPeerId === videoPeerId) clearLaserOverlay();
    },
    onTacticalPolicy(policy) {
      tactical.setPolicy(policy);
      setLaserActive(tactical.getDebugStats().tool);
    },
    onRemoteActiveGame(_peerId, game) {
      try { guestGameAutoProfile?.setHostGame?.(game || { exe: null, label: null }); } catch {}
    },
  });

  applyAudioMix();
  client.join({
    roomCode: code,
    displayName,
    avatarId: normalizeAvatarId(dom.avatarInput?.value),
    brokers: resolveActiveBrokers(),
  });
  clipboardStage = mountStageMedia({
    mesh:client,root:dom.stage,surfaces:[dom.stage],notice:mediaNotice,
    createTray:createStageMediaTray, guest:true,
    pasteMedia:androidRoom ? () => androidRoom.pasteMedia() : undefined,
    beforePick:()=>setLaserActive(false),
    onBusy:guestPad.setMediaPaused,
    onToggle(open) {
      document.getElementById('guest-media-status')?.remove();
      for (const button of [dom.mediaBtn,padMediaButton]) button.setAttribute('aria-pressed',String(open));
    },
    onAiming(active) {
      if (active && dom.stageWrap.dataset.phoneFull === 'tools') androidUi?.frame.setClean?.();
    },
    surface:()=>{
      const video = getActiveVideoEl();
      if (state.view !== 'room' || !video || state.curtainActive) return null;
      return {parent:dom.stage,video,fit:getFrameFit(),targetPeerId:state.wpActive ? null : videoPeerId,
        crop:state.wpActive ? null : getEffectiveCrop()};
    },
  });
  androidRoom?.join(code);
  mobileContacts?.setCurrentRoom(code, '', '');
  try {
  socialRoom = mountSocialRoom({
    desktop:false,
    openProfile: guestProfile.open,
    downloadPng: androidRoom ? (canvas,name) => {
      const dialog = document.querySelector('dialog[open] .ms-actions')?.closest('dialog') ||
        [...document.querySelectorAll('dialog[open]')].at(-1);
      const report = message => {
        if (!dialog?.open) return showToast(message);
        const info = document.createElement('div');
        info.className = 'gf-result';
        info.setAttribute('role','status');
        info.textContent = message;
        dialog.querySelector('.gf-result')?.remove();
        dialog.append(info);
        setTimeout(()=>info.remove(),4400);
      };
      saveCanvas(canvas,name,androidRoom).then(report,error=>report(error.message));
    } : undefined,
    onAndroidTurn: next => androidUi?.turn(next),
    onAndroidVideo: value => {
      boxVideo = value;
      androidRoom?.sync();
      androidUi?.sync();
    },
    setBoxActive(active) {
      if (active===kamiBoxOpen) return;
      kamiBoxOpen=active;
      socialRoom?.refresh();
      if (!active) boxVideo=false;
      if (active) guestPad.pause();
      syncAmbientFx();
    },
    closeDrawer:()=>setDrawerOpen(false),
    stageUnavailable:()=>!dom.waitingOverlay?.hasAttribute('data-idle'),
    videoActive:()=>state.hasRemoteVideo||state.wpActive,
    camStageBusy:()=>kamiBoxOpen || gamesOpen || state.curtainActive ||
      ['waiting','declined'].includes(client?.roomGate?.status),
    kind:()=>state.wpActive?'cinema':(client?.peers.get(videoPeerId)?.remoteProfile||'coop'),
    controlsBusy:()=>dom.stage.classList.contains('pad-playing'),
    busy:()=>Boolean(state.hasRemoteVideo||state.wpActive||dom.stage.classList.contains('pad-playing')),
    stage: dom.stage,
    computeVideoContentRect,
    getVideo: () => state.wpActive || (state.hasRemoteVideo && !state.curtainActive)
      ? getActiveVideoEl() : null,
    getFit: getFrameFit,
    getCrop: () => state.wpActive ? null : getEffectiveCrop(),
    getClient: () => client,
    getTitle: () => state.wpActive?state.wpTitle:client?.peers.get(videoPeerId)?.studioTitle||'',
    isHost: () => false,
    isQuiet: () => state.outputMuted || state.streamMuted || state.volumePct === 0,
    isEco: () => Boolean(navigator.connection?.saveData),
    isInputCaptured: () => state.laserActive || clipboardStage?.busy() || dom.stage.classList.contains('pad-playing') || remoteDesk.isActive() || wasdTouch.isActive(),
    toggleMic: toggleGuestMic,
    notify: text => showToast(text),
    announce: text => appendChatMessage('Sala', text, true),
  });
  } catch (err) {
    console.error('[KamiHub Guest] Falha ao iniciar recursos sociais da sala:', err);
  }
  cinema.attach(document.getElementById('social-toolbar'));
  androidUi?.attach(document.getElementById('social-toolbar'));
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
  try { guestFriendsPresence?.updateLocalActivity?.({ activeRoom: code, roomProfile: 'coop' }); } catch {}
  return true;
}

function leaveRoom() {
  suspendedControlMode = null;
  hostInterrupted = false;
  if (androidRoom) client?.stopMic();
  clearSocialRoom();
  dom.audioDialog.close();
  dom.videoStats?.close();
  viewerEnhancer.closeDialog();
  splitCrop.setPeekFull(false);
  enginePanel.clear();
  resetVideoStats();
  guestPad.reset();
  remoteDesk.reset();
  wasdTouch.reset();
  wakeOled.sync();
  if (wasdBtn) {
    wasdBtn.hidden = true;
    wasdBtn.setAttribute('aria-pressed', 'false');
    wasdBtn.classList.remove('is-active');
  }
  mobileContacts?.setCurrentRoom('');
  try {
    pocketLock?.unlock?.(true);
    guestGameAutoProfile?.setHostGame?.({ exe: null, label: null });
    guestFriendsPresence?.updateLocalActivity?.({ activeRoom: '', gameLabel: '' });
  } catch {}
  if (client) {
    client.leave();
    client = null;
  }
  androidRoom?.leave();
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
    clipboardStage?.dismiss();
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

  for (const [button,tool] of [[dom.laserBtn,'laser'],[dom.drawBtn,'draw'],[dom.textBtn,'text']]) {
    if (!button) continue;
    button.addEventListener('click', () => {
      setLaserActive(tactical.getDebugStats().tool === tool ? 'none' : tool);
    });
  }
  mountLaserPalette({colors:LASER_HEX,overlay:tactical,button:dom.laserColor,
    onColor:color=>{state.laserColor=tactical.setColor(color);}});
  tacticalKeys = bindTacticalKeys({overlay:tactical, canvas:dom.laserCanvas, select:setLaserActive,
    available:() => state.view === 'room' && !state.curtainActive && !!getActiveVideoEl() &&
      !remoteDesk.isActive() && !wasdTouch.isActive() && !dom.stage.classList.contains('pad-playing')});
  bindTacticalPointer(dom.laserCanvas, tactical, () =>
    state.view === 'room' && getActiveVideoEl() ? tactical.getDebugStats().tool : 'none');

  function openGuestStageMedia(button) {
    if (!getActiveVideoEl() || state.curtainActive) return mediaNotice('Aguarde uma transmissão ou Watch-Party.');
    setLaserActive(false);
    remoteDesk.setActive(false);
    wasdTouch.setActive(false);
    setDrawerOpen(false);
    clipboardStage?.toggle(button);
  }
  for (const button of [dom.mediaBtn,padMediaButton]) button.addEventListener('click', () => openGuestStageMedia(button));

  wasdBtn?.addEventListener('click', () => {
    wasdTouch.setActive(!wasdTouch.isActive());
  });

  dom.viewerFxBtn?.addEventListener('click', () => {
    guestPad.pause();
    viewerEnhancer.openDialog({ splitCrop, perfHud, wakeOled, hudLoupe });
  });

  document.getElementById('guest-nat-doctor-btn')?.addEventListener('click', () => {
    guestNatDoctor?.open?.();
  });
  document.getElementById('guest-pocket-lock-btn')?.addEventListener('click', () => {
    pocketLock?.toggle?.();
  });
  document.getElementById('guest-friends-btn')?.addEventListener('click', () => {
    mobileContacts?.openInRoomDrawer?.();
  });

  if (dom.videoStats) {
    const perfToggle = perfHud.buildToggleRow();
    dom.videoStats.append(perfToggle);
  }

  // Feature #19: Editar layouts de Controle Touch e WASD offline antes de entrar na sala
  const joinCard = dom.joinForm?.closest('.guest-join-card') || dom.joinForm?.parentElement;
  if (joinCard && !document.getElementById('guest-offline-editors')) {
    const box = document.createElement('section');
    box.id = 'guest-offline-editors';
    box.className = 'kh-offline-editors';
    box.setAttribute('aria-label', 'Configurar controles offline');
    const heading = document.createElement('div');
    heading.className = 'kh-offline-editors-head';
    heading.textContent = '🎮 Configurar Controles Offline (Antes de Entrar)';
    const row = document.createElement('div');
    row.className = 'kh-offline-editors-row';
    const touchEditBtn = document.createElement('button');
    touchEditBtn.id = 'guest-offline-pad-btn';
    touchEditBtn.type = 'button';
    touchEditBtn.className = 'guest-btn guest-btn-sm';
    touchEditBtn.textContent = '🕹 Editar Controle Touch';
    touchEditBtn.addEventListener('click', () => guestPad.openOfflineEditor?.());
    const wasdEditBtn = document.createElement('button');
    wasdEditBtn.id = 'guest-offline-wasd-btn';
    wasdEditBtn.type = 'button';
    wasdEditBtn.className = 'guest-btn guest-btn-sm';
    wasdEditBtn.textContent = '⌨ Editar WASD + Mouse';
    wasdEditBtn.addEventListener('click', () => wasdTouch.openOfflineEditor?.());
    row.append(touchEditBtn, wasdEditBtn);
    box.append(heading, row);
    const footer = joinCard.querySelector('.guest-join-footer');
    if (footer) joinCard.insertBefore(box, footer);
    else joinCard.append(box);
  }

  dom.fullscreenBtn.addEventListener('click', async () => {
    const stage = dom.stageWrap;
    if (document.fullscreenElement) return document.exitFullscreen().catch(() => {});
    if (androidUi?.frame.toggle()) return;
    if (stage.classList.contains('is-stage-expanded')) {
      stage.classList.remove('is-stage-expanded');
      return;
    }
    // No Safari sem fullscreen de elementos, manter os controles e o canvas
    // junto do vídeo, em vez de entrar no player nativo que esconde ambos.
    try { await stage.requestFullscreen(); }
    catch { stage.classList.add('is-stage-expanded'); }
  });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    if (clipboardStage?.dismiss()) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    dom.stageWrap.classList.remove('is-stage-expanded');
  });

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
    else {
      showToast('Aguarde a conexão com o host para consultar a Kami.', true);
      dom.toast?.prepend(createKamiPortrait());
    }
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
    renderRouteBadge();
    resizeLaserCanvas();

  });

  if (typeof ResizeObserver !== 'undefined' && dom.stage) {
    const ro = new ResizeObserver(() => resizeLaserCanvas());
    ro.observe(dom.stage);
  }

  watchGames(active => { gamesOpen = active; socialRoom?.refresh(); syncAmbientFx(); });
  watchVideo(active => { videoPlaying = active; syncAmbientFx(); });
  window.addEventListener('blur', () => { unfocused = true; syncAmbientFx(); });
  window.addEventListener('focus', () => { unfocused = false; syncAmbientFx(); });
  const watcher = new MutationObserver(syncAmbientFx);
  for (const element of [dom.stage, dom.stageWrap]) {
    watcher.observe(element, { attributes:true, attributeFilter:['class'] });
  }
  document.addEventListener('fullscreenchange', syncAmbientFx);
  window.addEventListener('pageshow', refreshGuestDay);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) clearLaserOverlay();
    sampleVideoFrames();
    refreshGuestDay();
  });

  if (reducedMotionMq && typeof reducedMotionMq.addEventListener === 'function') {
    reducedMotionMq.addEventListener('change', () => syncAmbientFx());
  }

  const cleanupOnUnload = () => {
    if (androidRoom) client?.stopMic();
    rememberBoxReload();
    try {
      clearSocialRoom();
      stopFrameSamples?.();
      guestPad.reset();
      remoteDesk.reset();
      wasdTouch.reset();
      wakeOled.destroy();
      splitCrop.destroy();
      perfHud.destroy();
      hudLoupe?.destroy?.();
      webNetCtrl?.destroy?.();
      viewerEnhancer.destroy();
      client?.leave();
      androidRoom?.leave();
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
prepareGuestAvatars();
try {
  const name = localStorage.getItem('kamihub.guest.name');
  if (name) dom.nameInput.value = name.slice(0,24);
} catch { /* Navegação sem armazenamento. */ }
const guestProfile = mountGuestProfile({
  name: dom.nameInput, avatar: dom.avatarInput, android: androidRoom,
  inRoom: () => state.view === 'room', leave: leaveRoom, pause: syncAmbientFx,
});
mobileContacts = mountMobileContacts({
  joinForm: dom.joinForm,
  sidePanel: dom.sidePanel,
  topbarRight: document.querySelector('.guest-topbar-right'),
  getAvatarElement: (id) => createAvatarElement(id, 26),
  myFriendCode: myGuestFriendCode,
  appearOffline: readAppearOffline(),
  onToggleAppearOffline: (nextVal) => {
    writeAppearOffline(nextVal);
    guestFriendsPresence?.setAppearOffline?.(nextVal);
    mobileContacts?.setAppearOffline?.(nextVal);
    showToast(nextVal ? '👻 Modo Invisível ativado — você aparece offline.' : '🟢 Status Online visível para amigos.');
  },
  getPresence: (code) => guestFriendsPresence?.getPresence?.(code) || { online: false, status: 'offline' },
  onFriendAdded: (code) => {
    try {
      guestFriendsPresence?.setFriendsCodes?.((mobileContacts?.getSavedRooms?.() || []).map((r) => r.code));
      guestFriendsPresence?.sendFriendAdd?.(code);
    } catch {}
  },
  onInviteFriend: (entry) => {
    const roomCode = state.view === 'room' && state.roomCode ? state.roomCode : entry?.code;
    if (!roomCode) return showToast('Entre em uma sala para chamar amigos.', true);
    const res = guestFriendsPresence?.sendRoomInvite?.(entry.code, {
      roomCode,
      roomProfile: 'coop',
      gameLabel: guestGameAutoProfile?.currentGame?.()?.label || '',
    });
    if (res?.ok) showToast(`📣 Convite enviado para ${entry.label || entry.hostName || entry.code}!`);
    else showToast(res?.reason || 'Aguarde alguns segundos antes de chamar novamente.', true);
  },
  onAcceptRequest: (req) => {
    guestPendingRequests = guestPendingRequests.filter((r) => r.fromCode !== req.fromCode);
    mobileContacts?.setPendingRequests?.(guestPendingRequests);
    mobileContacts?.recordVisit?.({ code: req.fromCode, hostName: req.fromName, avatarId: req.avatarId, star: true });
    guestFriendsPresence?.setFriendsCodes?.((mobileContacts?.getSavedRooms?.() || []).map((r) => r.code));
    showToast(`👋 ${req.fromName || req.fromCode} adicionado!`);
  },
  onDismissRequest: (req) => {
    guestPendingRequests = guestPendingRequests.filter((r) => r.fromCode !== req.fromCode);
    mobileContacts?.setPendingRequests?.(guestPendingRequests);
  },
  onCopyMyCode: async (code) => {
    try { await navigator.clipboard.writeText(code); showToast(`Código ${code} copiado!`); } catch { showToast(`Seu código: ${code}`); }
  },
  onEnterRoom: (code) => {
    if (dom.codeInput) dom.codeInput.value = code;
    enterRoom(code, dom.nameInput?.value || 'Convidado');
  },
  showToast,
});
try {
  guestGameAutoProfile = createGameAutoProfile({
    onCapture: () => ({
      pad: guestPad.getProfileSnapshot?.() || null,
      wasd: wasdTouch.getProfileSnapshot?.() || null,
      viewer: viewerEnhancer.getProfileSnapshot?.(splitCrop) || null,
    }),
    onApply: (prof) => {
      if (prof?.pad) guestPad.applyProfileSnapshot?.(prof.pad);
      if (prof?.wasd) wasdTouch.applyProfileSnapshot?.(prof.wasd);
      if (prof?.viewer) viewerEnhancer.applyProfileSnapshot?.(prof.viewer, splitCrop);
    },
    onNotify: showToast,
  });
  if (dom.sidePanel) {
    const slot = document.createElement('div');
    slot.id = 'guest-game-auto-profile-slot';
    guestGameAutoProfile.mountControl(slot);
    dom.sidePanel.append(slot);
  }
} catch {}
try {
  const lockBtn = document.getElementById('guest-pocket-lock-btn');
  pocketLock = createPocketLock({
    hostEl: dom.stage,
    onChange(locked) {
      if (lockBtn) {
        lockBtn.setAttribute('aria-pressed', String(locked));
        lockBtn.classList.toggle('is-active', locked);
      }
      androidUi?.frame?.setPocketLocked?.(locked);
    },
    notify: showToast,
  });
} catch {}
try {
  guestNatDoctor = createNatDoctor({
    mode: 'guest',
    getRouteSnapshot: () => ({
      route: state.route,
      rttMs: state.rttMs,
      wssConnected: state.wssConnected,
    }),
  });
} catch {}
try {
  guestFriendsPresence = createFriendsPresence({
    myCode: myGuestFriendCode,
    getIdentity: () => ({
      name: dom.nameInput?.value?.trim() || state.displayName || 'Convidado',
      avatarId: normalizeAvatarId(dom.avatarInput?.value),
      activeRoom: state.view === 'room' ? state.roomCode : '',
      roomProfile: 'coop',
      gameLabel: guestGameAutoProfile?.currentGame?.()?.label || '',
    }),
    getFriendsCodes: () => (mobileContacts?.getSavedRooms?.() || []).map((r) => r.code),
    initialAppearOffline: readAppearOffline(),
    onPresenceChange: (map) => mobileContacts?.setPresenceMap?.(map),
    onFriendRequest: (req) => {
      const saved = mobileContacts?.getSavedRooms?.() || [];
      if (saved.some((r) => r.code === req.fromCode) || guestPendingRequests.some((r) => r.fromCode === req.fromCode)) return;
      guestPendingRequests = [req, ...guestPendingRequests].slice(0, 10);
      mobileContacts?.setPendingRequests?.(guestPendingRequests);
      showToast(`👋 ${req.fromName || req.fromCode} adicionou você em Amigos!`);
    },
    onRoomInvite: (invite) => {
      showIncomingInviteToast({
        invite,
        onJoin: () => {
          if (dom.codeInput) dom.codeInput.value = invite.roomCode;
          enterRoom(invite.roomCode, dom.nameInput?.value || 'Convidado');
        },
      });
    },
    onInviteAck: () => showToast('✓ Convite entregue ao amigo!'),
  });
  guestFriendsPresence.start();
  window.addEventListener('pagehide', () => guestFriendsPresence?.stop?.());
} catch {}
cinema = mountGuestCinema({
  dom, state, android:androidRoom, pause:syncAmbientFx, applySync:handleWatchPartyMessage,
  ready:()=>client?.sendWatchPartyReady({mode:'local',title:state.wpTitle}),
  session:()=>({
    title:client?.peers.get(videoPeerId)?.studioTitle,
    names:[dom.nameInput.value,...(client?.getPeers()||[]).map(p=>p.name)].filter(Boolean).slice(0,4),
  }),
});
inspectInitialUrl();
bindEvents();
if (androidRoom) {
  const {mountAndroidFeatures} = await import('./android-features.js?v=199');
  androidUi = mountAndroidFeatures({
    bridge:androidRoom, dom, state, enterRoom, leaveRoom, setJoinNotice, setDrawerOpen,
    editControls: () => guestPad.openOfflineEditor(),
    motionPad: () => guestPad.motionState(),
    cameraBack: () => socialRoom?.kamiCam?.back?.(),
    frameChanged: () => { resizeLaserCanvas(); socialRoom?.refresh(); clipboardStage?.sync(); },
    closeStageMedia: () => clipboardStage?.dismiss(),
    openMedia: (button) => {
      if (!getActiveVideoEl() || state.curtainActive) return mediaNotice('Aguarde uma transmissão ou Watch-Party.');
      setLaserActive(false);
      remoteDesk.setActive(false);
      wasdTouch.setActive(false);
      setDrawerOpen(false);
      clipboardStage?.toggle(button);
    },
    stopDrawing: () => setLaserActive(false),
    box:()=>kamiBoxOpen && !boxVideo, getClient:()=>client, toast:showToast, pause:syncAmbientFx,
  });
  androidUi?.frame?.setPocketLockHandler?.(() => pocketLock?.toggle?.());
} else {
  try {
    webNetCtrl = createNetworkProfileController({
      onApply: (profile) => {
        document.documentElement.dataset.netProfile = profile.bitrateHint || 'max';
      },
      onHandover: () => {
        if (state.view === 'room' && client) recoverAndroidRoom(client, 'handover');
      },
      notify: showToast,
    });
  } catch {}
}
syncAmbientFx();
restoreBoxReload();
