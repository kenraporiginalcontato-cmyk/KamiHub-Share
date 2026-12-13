import { createPadEditor } from './pad-editor.js?v=096';
import { createPadDevices, mergePadStates } from './pad-devices.js?v=096';
import { NEUTRAL_GAMEPAD_STATE } from './pad-mapping.js?v=096';

// O editor e a leitura de dispositivos só são iniciados quando a pessoa abre
// Controle. A edição e os testes continuam locais, mesmo sem um slot.
export function bindGuestPad({ stage, button, getClient, onOpen, notify }) {
  let editor, devices;
  let grant = null;
  let blocked = false;
  let playing = false;
  let touch = NEUTRAL_GAMEPAD_STATE;
  let hardware = NEUTRAL_GAMEPAD_STATE;

  function stop() {
    playing = false;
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
