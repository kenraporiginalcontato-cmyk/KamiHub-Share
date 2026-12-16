import { createPadEditor } from './pad-editor.js?v=140';
import { createPadDevices, mergePadStates } from './pad-devices.js?v=140';
import { NEUTRAL_GAMEPAD_STATE } from './pad-mapping.js?v=140';

// O editor e a leitura de dispositivos só são iniciados quando a pessoa abre
// Controle. A edição e os testes continuam locais, mesmo sem um slot.
export function bindGuestPad({ stage, button, getClient, onOpen, notify, onAndroidRumble }) {
  let editor, devices;
  let grant = null;
  let blocked = false;
  let playing = false;
  let touch = NEUTRAL_GAMEPAD_STATE;
  let hardware = NEUTRAL_GAMEPAD_STATE;
  let detachRumble;

  function authorizedHost() {
    if (!playing || blocked || !grant || document.hidden) return null;
    const client = getClient();
    if (client?.padGrant !== grant || client.roomOwnerPeerId !== grant.peerId) return null;
    const peer = client.peers.get(grant.peerId);
    if (!peer || peer.closed || peer.interrupted || peer.curtain || peer.streamStopped ||
        peer.controlDc?.readyState !== 'open' || peer.padGrant?.slot !== grant.slot ||
        peer.padGrant.epoch !== grant.epoch) return null;
    return peer;
  }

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

  function stop() {
    playing = false;
    detachRumble?.();
    getClient()?.releasePad();
    touch = hardware = NEUTRAL_GAMEPAD_STATE;
    devices?.setPlaying(false);
  }

  function pause() {
    if (!playing) return;
    stop();
    editor?.close();
  }

  function onMode(mode) {
    if (mode !== 'play' || !grant || blocked || document.hidden) {
      stop();
      return;
    }
    playing = true;
    devices?.setPlaying(true);
    if (!detachRumble) listenForRumble();
  }

  function updateState(source, state) {
    if (!playing || blocked || !grant || document.hidden) return;
    if (source === 'touch') touch = state;
    else hardware = state;
    getClient()?.sendPadState(mergePadStates(touch, hardware));
  }

  function setGrant(next) {
    const previous = grant;
    grant = blocked ? null : next;
    if (previous === grant) return;
    pause();
    editor?.setGrant(grant);
    button.classList.toggle('is-active', Boolean(grant));
    button.textContent = grant ? `Controle ${grant.slot}` : 'Controle';
    if (grant) {
      notify(`Controle ${grant.slot} liberado${grant.role ? ' · ' + grant.role : ''}. Abra Controle para jogar.`);
    } else if (previous) {
      notify('Controle pausado. Seu layout continua salvo neste aparelho.');
    }
  }

  button.addEventListener('click', () => {
    onOpen();
    if (!editor) {
      editor = createPadEditor({
        stage,
        onMode,
        onState: state => updateState('touch', state),
        bindDevices: container => {
          devices = createPadDevices(container, { onState: state => updateState('hardware', state) });
          devices.setPlaying(playing);
          return devices;
        },
      });
    }
    editor.setGrant(grant);
    editor.open();
  });

  window.addEventListener('blur', pause);
  window.addEventListener('pagehide', pause);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pause();
  });
  document.addEventListener('focusin', event => {
    if (!stage.contains(event.target) && event.target.matches?.('input,textarea,select,[contenteditable]')) pause();
  });

  return {
    setGrant,
    pause,
    androidButtonB(down) {
      if (typeof down === 'boolean' && authorizedHost()) devices?.androidButtonB(down);
    },
    setBlocked(value) {
      blocked = value;
      setGrant(getClient()?.padGrant ?? null);
    },
    reset() {
      stop();
      editor?.destroy();
      devices = editor = null;
      blocked = false;
      grant = null;
      button.classList.remove('is-active');
      button.textContent = 'Controle';
    },
  };
}
