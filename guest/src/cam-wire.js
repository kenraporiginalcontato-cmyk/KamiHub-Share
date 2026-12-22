import { CAM_MAX_CHARS } from './kami-cam-video.js?v=192';

// A câmera compartilha a conexão WebRTC, mas não a fila de comandos do jogo.
// Cada lado abre o seu canal de saída apenas após ligar a câmera.
export const CAMERA_CHANNEL = 'kami-cam-v1';
export const CAMERA_LIMIT = CAM_MAX_CHARS;

const MAX_MESSAGE = 8192;
const open = dc => dc?.readyState === 'open';

function outgoing(peer) {
  if (peer.camTx && !['closed', 'closing'].includes(peer.camTx.readyState)) return peer.camTx;
  if (peer.capabilities?.camChannel !== true || peer.camUnsupported) return null;
  try {
    // A mensagem "off" deve chegar depois do último quadro. Não acumular
    // quadros em uma conexão lenta é responsabilidade de sendCamera abaixo.
    const dc = peer.pc.createDataChannel(CAMERA_CHANNEL, { ordered: true, priority: 'low' });
    peer.camTx = dc;
    const clear = () => { if (peer.camTx === dc) peer.camTx = null; };
    dc.addEventListener('close', clear, { once: true });
    return dc;
  } catch {
    peer.camUnsupported = true;
    return null;
  }
}

export function cameraDedicated(client, ids, reduced) {
  let enhanced = Boolean(ids?.length) && !reduced;
  for (const id of ids || []) {
    const peer = client?.peers?.get(id);
    if (!peer || peer.closed || peer.interrupted || !open(peer.controlDc) || !open(outgoing(peer))) enhanced = false;
  }
  return enhanced;
}

// null indica um cliente anterior, que só recebe o formato leve original.
// Nunca jogar o excesso do canal dedicado na fila de comandos.
export function sendCamera(peer, message) {
  const frame = message.payload.op === 'frame';
  const dc = frame ? outgoing(peer) : peer.camTx;
  if (!dc) return null;
  if (!open(dc) || (frame && (dc.bufferedAmount >= CAMERA_LIMIT || peer.controlDc.bufferedAmount >= 16384))) return false;
  try {
    dc.send(JSON.stringify(message));
    return true;
  } catch {
    return false;
  }
}

export function bindCameraChannel(client, peer, dc, receive) {
  if (peer.closed || client.peers.get(peer.id) !== peer || !dc.ordered ||
      (peer.camRx && !['closed', 'closing'].includes(peer.camRx.readyState))) {
    dc.close();
    return;
  }
  peer.camRx = dc;
  dc.addEventListener('close', () => { if (peer.camRx === dc) peer.camRx = null; }, { once: true });
  dc.addEventListener('message', ({data}) => {
    if (peer.camRx !== dc || !open(dc) || typeof data !== 'string' || data.length > MAX_MESSAGE) return;
    let msg;
    try { msg = JSON.parse(data); } catch { return; }
    if (msg?.type === 'social-1' && msg.topic === 'kamicam') receive(client, peer, msg, dc);
  });
}

export function closeCameraChannels(peer) {
  for (const key of ['camTx', 'camRx']) {
    const dc = peer[key];
    peer[key] = null;
    dc?.close();
  }
}
