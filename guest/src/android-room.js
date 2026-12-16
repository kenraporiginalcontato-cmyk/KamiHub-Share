// O nonce pertence ao documento carregado pelo WebView. Não vai para o
// armazenamento, para a sala KH02 nem para atributos ou eventos do DOM.
const ORIGIN = 'https://appassets.androidplatform.net';
const COMMAND = /^kh2\|([a-f0-9]{32})\|(?:hello|([1-9]\d{0,8})\|(mute|unmute|leave|pad\|[01]))$/;

export function bindAndroidRoom({stage, flags, onMic, onLeave, onPad, hello}, host = window) {
  const local = () => host === host.top && host.location.origin === ORIGIN &&
    host.location.pathname === '/guest/index.html';
  if (!local() || typeof host.KamiAndroid?.postMessage !== 'function') return null;

  const bridge = host.KamiAndroid;
  let token = '', code = '', last = '', visit = 0;
  let saving = null;
  let features;
  const ui = cmd => {
    if (!local() || host.KamiAndroid !== bridge || !token ||
        !/^(?:ready|scan|exit|update|turn|pip|playing\|[01]|haptic\|(?:tap|heavy|bumper|confirm|error)|prefs\|(?:auto|game|cinema|battery)\|(?:auto|portrait|landscape)\|[01]\|[01])$/.test(cmd)) return false;
    try { return bridge.postMessage('kh2|' + token + '|ui|' + visit + '|' + cmd) === true; }
    catch { return false; }
  };

  // Uma transferência por vez. Não repassar URLs blob, caminhos ou URIs à Activity.
  async function saveFile(blob, name) {
    const png = blob?.type === 'image/png';
    const validName = png ? /^[a-z0-9][a-z0-9_-]{0,95}\.png$/i : /^[a-z0-9][a-z0-9_-]{0,95}\.kamihub-profile\.json$/i;
    if (!local() || !token || saving || host.KamiAndroid !== bridge ||
        !(blob instanceof Blob) || (!png && blob.type !== 'application/json') ||
        !validName.test(name) || !blob.size || blob.size > (png ? 4 : 2) * 1024 * 1024) {
      throw Error('Arquivo inválido ou outro download em andamento.');
    }
    const key = token, id = crypto.randomUUID().slice(0,8);
    const post = body => {
      if (!local() || token !== key || host.KamiAndroid !== bridge ||
          bridge.postMessage('kh2|' + key + '|' + body) !== true) {
        throw Error('O Android recusou o arquivo. Aguarde um instante e tente novamente.');
      }
    };
    let timeout;
    try {
      const done = new Promise(resolve => { saving = { id, resolve }; });
      const encoded = await new Promise((resolve,reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result.split(',')[1]);
        reader.onerror = reader.onabort = () => reject(Error('Não consegui ler o arquivo.'));
        reader.readAsDataURL(blob);
      });
      post(['save',id,blob.type,name,encoded.length].join('|'));
      for (let offset = 0; offset < encoded.length; offset += 49152) {
        post(['part',id,offset,encoded.slice(offset,offset+49152)].join('|'));
        if (offset % (49152*8) === 49152*7) await new Promise(resolve => setTimeout(resolve,0));
      }
      post('end|' + id);
      timeout = setTimeout(() => saving?.resolve('timeout'),120000);
      const status = await done;
      if (status === 'ok') return 'Arquivo salvo em Downloads/KamiHub.';
      if (status === 'chosen') return 'Arquivo salvo na pasta escolhida.';
      if (status === 'cancel') return 'Download cancelado.';
      throw Error(status === 'timeout' ? 'O Android não confirmou o download.' : 'Não consegui salvar. Confira o arquivo e o espaço livre.');
    } finally {
      clearTimeout(timeout);
      saving = null;
    }
  }

  function send(body) {
    if (!local() || !token || host.KamiAndroid !== bridge) return false;
    try {
      bridge.postMessage('kh2|' + token + '|' + visit + '|' + body);
      return true;
    } catch { return false; }
  }

  function sync(force = false) {
    if (!token || !code) return;
    const {mic, video, watch, box} = flags();
    const active = stage.classList.contains('pad-playing');
    const bits = [mic, video, watch, box, active].map(v => v === true ? 1 : 0);
    const next = ['room', code, ...bits].join('|');
    if ((force || last !== next) && send(next)) last = next;
  }

  function leave() {
    if (!code) return;
    code = last = '';
    send('leave');
  }

  async function receive(event) {
    // postWebMessage da Activity não tem WindowProxy de origem. Mesmo
    // postMessage da própria página não tem permissão para comandar o mic.
    if (!local() || event.isTrusted !== true || event.source !== null ||
        (event.origin && event.origin !== 'null' && event.origin !== ORIGIN) ||
        typeof event.data !== 'string' || event.data.length > 66) return;
    const receipt = /^kh2\|([a-f0-9]{32})\|saved\|([a-f0-9]{8})\|(ok|chosen|cancel|error)$/.exec(event.data);
    if (receipt) {
      if (receipt[1] === token && receipt[2] === saving?.id) saving.resolve(receipt[3]);
      return;
    }
    const feature = /^kh2\|([a-f0-9]{32})\|ui\|(0|[1-9]\d{0,8})\|(back|(?:invite|qr)\|[A-Z0-9]{6}|resume|network|pip\|[01]|nopip)$/.exec(event.data);
    if (feature) {
      if (token && feature[1] === token && feature[2] === String(visit)) features?.(feature[3]);
      return;
    }
    const match = COMMAND.exec(event.data);
    if (!match) return;
    const [, nonce, round, action] = match;
    if (!action) {
      token = nonce;
      sync(true);
      features?.('ready');
      return;
    }
    if (nonce !== token || !code || round !== String(visit)) return;
    if (action === 'leave') return onLeave();
    if (action === 'pad|1' || action === 'pad|0') {
      if (stage.classList.contains('pad-playing')) onPad(action === 'pad|1');
      return;
    }
    const room = code, previous = last;
    try { await onMic(action === 'unmute'); }
    finally {
      // Se o comando já estava aplicado ou a permissão foi negada, a
      // notificação também precisa de uma confirmação do estado efetivo.
      if (code === room && token === nonce && round === String(visit) && previous === last) sync(true);
    }
  }

  // Aplicar no APK e apenas ao controle ativo. O editor e o resto da
  // interface continuam com rolagem, seleção e gestos de acessibilidade.
  const style = host.document.createElement('style');
  style.textContent = 'body.pad-playing {overscroll-behavior:none}' +
    '#guest-stage.pad-playing {touch-action:none;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none}';
  host.document.head.append(style);
  stage.addEventListener('contextmenu', event => {
    if (stage.classList.contains('pad-playing')) event.preventDefault();
  });
  host.addEventListener('message', receive);
  if (hello) receive(hello);
  return {
    join(next) {
      if (typeof next !== 'string' || !/^[A-Z0-9]{6}$/.test(next)) return;
      if (code) leave();
      visit++;
      code = next;
      sync();
    },
    sync, leave, saveFile, ui,
    bindFeatures(fn) {
      features = fn;
      if (token) features('ready');
    },
    rumble(strength, duration) {
      if (!code || !Number.isInteger(strength) || strength < 0 || strength > 255 ||
          !Number.isInteger(duration) || duration < 0 || duration > 180 ||
          (strength && duration && (!stage.classList.contains('pad-playing') || host.document.hidden))) return false;
      return send('rumble|' + strength + '|' + duration);
    },
  };
}
