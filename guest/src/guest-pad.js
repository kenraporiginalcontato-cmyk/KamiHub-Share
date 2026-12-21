import { createPadEditor } from './pad-editor.js?v=171';
import { createPadDevices, mergePadStates } from './pad-devices.js?v=171';
import { NEUTRAL_GAMEPAD_STATE } from './pad-mapping.js?v=171';
import { createPadTurbo } from './pad-turbo.js?v=171';

// O editor e a leitura de dispositivos só são iniciados quando a pessoa abre
// Controle. A edição e os testes continuam locais, mesmo sem um slot.
export function bindGuestPad({ stage, button, getClient, onOpen, notify, onAndroidRumble, mediaButton }) {
  let editor, devices, editorStage, offlineStage;
  let grant = null;
  let blocked = false;
  let playing = false;
  let wantedPlay = false;
  let mediaPaused = false;
  let touch = NEUTRAL_GAMEPAD_STATE;
  let hardware = NEUTRAL_GAMEPAD_STATE;
  let detachRumble;
  const padTurbo = createPadTurbo({
    stage,
    onRecompute: () => {
      if (!playing || blocked || !grant || document.hidden) return;
      getClient()?.sendPadState(padTurbo.transform(mergePadStates(touch, hardware)));
    },
    showToast: notify,
  });

  function isStageVisible() {
    if (!stage || !stage.isConnected || stage.hidden) return false;
    try {
      const st = window.getComputedStyle?.(stage);
      if (st && st.display === 'none') return false;
      const rect = stage.getBoundingClientRect?.();
      if (rect && (rect.width < 10 || rect.height < 10)) return false;
    } catch {}
    return true;
  }

  function ensureOfflineStage() {
    if (offlineStage && offlineStage.isConnected) return offlineStage;
    offlineStage = document.getElementById('pad-offline-stage');
    if (!offlineStage) {
      offlineStage = document.createElement('div');
      offlineStage.id = 'pad-offline-stage';
      offlineStage.className = 'pad-offline-stage';
      document.body.append(offlineStage);
    }
    return offlineStage;
  }

  function cleanupOfflineStage() {
    if (offlineStage && offlineStage.isConnected && editorStage !== offlineStage) {
      offlineStage.remove();
      offlineStage = null;
    }
  }

  function ensureEditor(targetStage = stage) {
    const resolved = targetStage || ensureOfflineStage();
    if (editor && editorStage === resolved) return editor;
    if (editor) {
      editor.destroy();
      editor = devices = null;
      editorStage = null;
    }
    if (resolved !== offlineStage) cleanupOfflineStage();
    editorStage = resolved;
    editor = createPadEditor({
      stage: resolved,
      mediaButton: resolved === stage ? mediaButton : null,
      onMode,
      onState: state => updateState('touch', state),
      bindDevices: container => {
        const sendMouse = ev => getClient?.()?.sendInputEvent?.(ev);
        devices = createPadDevices(container, {
          onState: state => updateState('hardware', state),
          onMouseMoveRel: (dx, dy) => sendMouse({ MouseMoveRel: { dx: Math.round(dx), dy: Math.round(dy) } }),
          onMouseButton: (btn, pressed) => sendMouse({
            MouseButton: { button: btn === 'right' ? 'Right' : btn === 'middle' ? 'Middle' : 'Left', pressed: Boolean(pressed) },
          }),
          onMouseWheel: (wx, wy) => sendMouse({ MouseWheel: { delta_x: Math.round(wx), delta_y: Math.round(wy) } }),
          onMouseShortcut: kind => {
            if (kind === 'double-click') {
              sendMouse({ MouseButton: { button: 'Left', pressed: true } });
              sendMouse({ MouseButton: { button: 'Left', pressed: false } });
              setTimeout(() => {
                sendMouse({ MouseButton: { button: 'Left', pressed: true } });
                sendMouse({ MouseButton: { button: 'Left', pressed: false } });
              }, 45);
            } else if (kind === 'escape-or-kb') {
              sendMouse({ KeyScan: { scancode: 0x01, extended: false, pressed: true } });
              sendMouse({ KeyScan: { scancode: 0x01, extended: false, pressed: false } });
            } else if (kind === 'enter') {
              sendMouse({ KeyScan: { scancode: 0x1c, extended: false, pressed: true } });
              sendMouse({ KeyScan: { scancode: 0x1c, extended: false, pressed: false } });
            }
          },
          onGamepadMouseToggle: on => notify?.(on
            ? '🖱 Controle físico em MODO MOUSE (Esq=cursor · A=clique · B=dir · Dir=scroll · Select+L1 volta ao jogo)'
            : '🎮 Controle físico de volta ao MODO JOGO'),
        });
        devices.setPlaying(playing);
        return devices;
      },
    });
    return editor;
  }

  function currentHost() {
    if (blocked || !grant || document.hidden) return null;
    const client = getClient?.();
    if (!client) return null;
    if (client.padGrant !== grant || client.roomOwnerPeerId !== grant.peerId) return null;
    const peer = client.peers?.get(grant.peerId);
    if (!peer || peer.closed || peer.interrupted || peer.curtain || peer.streamStopped ||
        peer.controlDc?.readyState !== 'open' || peer.padGrant?.slot !== grant.slot ||
        peer.padGrant.epoch !== grant.epoch) return null;
    return peer;
  }
  function authorizedHost() { return playing ? currentHost() : null; }

  function listenForRumble() {
    if (typeof onAndroidRumble !== 'function') return;
    const peer = authorizedHost();
    const dc = peer?.hidDc;
    if (!dc) return;
    let nextPulse = 0, active = false;
    function feedback({ data }) {
      if (typeof data !== 'string' || data.length > 100 || dc.readyState !== 'open' ||
          authorizedHost() !== peer || peer.hidDc !== dc) return;
      let msg;
      try { msg = JSON.parse(data); } catch { return; }
      if (msg?.op !== 'rumble' || Object.keys(msg).length !== 3 ||
          ![msg.large_motor, msg.small_motor].every(n => Number.isInteger(n) && n >= 0 && n <= 255)) return;
      const strength = Math.max(msg.large_motor, msg.small_motor);
      const now = performance.now();
      if (strength ? now < nextPulse : !active) return;
      if (strength) nextPulse = now + 50;
      active = strength > 0;
      onAndroidRumble(strength, active ? 120 : 0);
    }
    dc.addEventListener('message', feedback);
    detachRumble = () => {
      dc.removeEventListener('message', feedback);
      detachRumble = null;
      if (active) onAndroidRumble(0, 0);
    };
  }

  function releaseAll() {
    editor?.releaseAll?.();
    devices?.releaseAll?.();
    padTurbo.pause?.();
    touch = hardware = NEUTRAL_GAMEPAD_STATE;
    getClient?.()?.releasePad?.();
  }

  function stop() {
    playing = false;
    padTurbo.setPlaying(false);
    padTurbo.reset();
    if (mediaPaused) {
      mediaPaused = false;
      editor?.setMediaPaused(false);
    }
    detachRumble?.();
    getClient?.()?.releasePad?.();
    touch = hardware = NEUTRAL_GAMEPAD_STATE;
    devices?.setPlaying(false);
  }

  function pause() {
    if (!playing && !mediaPaused) return;
    stop();
    editor?.close();
  }

  // Mantém a geometria do vídeo enquanto o teclado, toque e controle físico
  // ficam neutros. Perder a permissão ou sair da sala cancela a retomada.
  function setMediaPaused(active) {
    if (active) {
      if (!playing) return;
      stop();
      mediaPaused = true;
      editor.setMediaPaused(true);
    } else if (mediaPaused) {
      mediaPaused = false;
      editor.setMediaPaused(false);
      if (currentHost()) onMode('play');
      else editor.close();
    }
  }

  function onMode(mode) {
    if (mode !== 'play' || !grant || blocked || document.hidden) {
      if (mode === 'off' && !grant) {
        // Mantém wantedPlay intacto se perdeu o grant durante reconexão transitória.
      } else {
        wantedPlay = false;
      }
      if (mode === 'off' && offlineStage && editorStage === offlineStage) {
        offlineStage.hidden = true;
      }
      stop();
      return;
    }
    wantedPlay = true;
    playing = true;
    padTurbo.setPlaying(true);
    devices?.setPlaying(true);
    if (!detachRumble) listenForRumble();
  }

  function updateState(source, state) {
    if (!playing || blocked || !grant || document.hidden) return;
    if (source === 'touch') touch = state;
    else hardware = state;
    getClient?.()?.sendPadState(padTurbo.transform(mergePadStates(touch, hardware)));
  }

  function setGrant(next) {
    const previous = grant;
    const wasPlaying = playing || wantedPlay;
    grant = blocked ? null : next;
    if (previous === grant) return;
    pause();
    if (wasPlaying && !grant) wantedPlay = true;
    editor?.setGrant(grant);
    button?.classList.toggle('is-active', Boolean(grant));
    if (button) button.textContent = grant ? `Controle ${grant.slot}` : 'Controle';
    if (grant) {
      notify?.(`Controle ${grant.slot} liberado${grant.role ? ' · ' + grant.role : ''}. Abra Controle para jogar.`);
    } else if (previous) {
      notify?.('Controle pausado. Seu layout continua salvo neste aparelho.');
    }
  }

  function openOfflineEditor() {
    const targetStage = isStageVisible() ? stage : ensureOfflineStage();
    if (targetStage === offlineStage) offlineStage.hidden = false;
    const ed = ensureEditor(targetStage);
    ed.setGrant(grant);
    ed.open();
  }

  function resumeIfPermitted() {
    if (blocked || !grant || document.hidden) return false;
    if (playing) return true;
    if (!stage || !isStageVisible()) return false;
    const ed = ensureEditor(stage);
    ed.setGrant(grant);
    return Boolean(ed.resumePlay?.());
  }

  button?.addEventListener('click', () => {
    onOpen?.();
    const ed = ensureEditor(stage);
    ed.setGrant(grant);
    ed.open();
  });

  window.addEventListener('blur', pause);
  window.addEventListener('pagehide', pause);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pause();
  });
  document.addEventListener('focusin', event => {
    if (stage && !stage.contains(event.target) && !event.target.closest?.('.stage-media-tray') &&
        event.target.matches?.('input,textarea,select,[contenteditable]')) pause();
  });

  return {
    setGrant,
    pause,
    setMediaPaused,
    openOfflineEditor,
    releaseAll,
    isPlaying: () => Boolean(playing),
    resumeIfPermitted,
    androidButtonB(down) {
      if (typeof down === 'boolean' && authorizedHost()) devices?.androidButtonB(down);
    },
    setBlocked(value) {
      blocked = value;
      setGrant(getClient?.()?.padGrant ?? null);
    },
    reset() {
      wantedPlay = false;
      stop();
      editor?.destroy();
      devices = editor = editorStage = null;
      cleanupOfflineStage();
      blocked = false;
      grant = null;
      button?.classList.remove('is-active');
      if (button) button.textContent = 'Controle';
    },
  };
}
