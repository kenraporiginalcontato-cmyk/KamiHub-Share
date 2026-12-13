// Medições do produtor nativo. A taxa publicada é a observada, não a meta
// do perfil. A conexão da sala continua independente da transmissão.
const encoders = new Set(['AMF', 'NVENC', 'MFT', 'NVENC via MFT', 'MFT (AMD)', 'MFT (Intel)']);
const routes = new Set(['LAN', 'P2P', 'Relay']);
const number = (n, max) => Number.isFinite(n) && n >= 0 && n <= max ? n : null;
const count = (n, max) => Number.isSafeInteger(n) ? number(n, max) : null;
const format = (n, suffix = '', decimals = 1) => n == null ? '—'
  : n.toLocaleString('pt-BR', { maximumFractionDigits: decimals }) + suffix;

export function readNativeStats(message) {
  if (message?.type !== 'native-stats') return null;
  const packets = count(message.hid_packets, Number.MAX_SAFE_INTEGER);
  return {
    encoder: encoders.has(message.encoder) ? message.encoder : null,
    encode_ms: number(message.encode_ms, 60000),
    bitrate_mbps: number(message.bitrate_mbps, 10000),
    fps: number(message.fps, 1000),
    nacks_per_s: number(message.nacks_per_s, 1e6),
    hid_ms: packets > 0 && message.hid_samples !== 0 ? number(message.hid_ms, 60000) : null,
    route: routes.has(message.route) ? message.route : null,
    peers: count(message.peers, 4),
    hid_packets: packets,
  };
}

const metrics = [
  ['encoder', 'Encoder', 'Codificador de vídeo ativo'],
  ['encode_ms', 'Encode', 'Tempo de codificação no host'],
  ['bitrate_mbps', 'Taxa real', 'Taxa de vídeo medida no host'],
  ['fps', 'FPS', 'Quadros codificados por segundo'],
  ['nacks_per_s', 'NACK/s', 'Pedidos de retransmissão por segundo'],
  ['hid_ms', 'HID Rust', 'Tempo de despacho do controle no host, percentil 95'],
];

// Só desenha quando o painel está aberto. O próximo relatório substitui o
// anterior por completo, inclusive quando uma métrica perdeu a amostra.
export function createNativeStatsPanel(section, now = () => performance.now()) {
  const samples = new Map();
  function node(tag, parent, label = '') {
    const element = section.ownerDocument.createElement(tag);
    element.textContent = label;
    parent.append(element);
    return element;
  }
  const header = node('div', section);
  header.className = 'engine-head';
  const title = node('strong', header);
  const route = node('span', header);
  route.dataset.metric = 'route';
  route.title = 'Rota do vídeo';
  const body = node('div', section);
  const grid = node('dl', body);
  const values = {};
  for (const [key, label, hint] of metrics) {
    const cell = node('div', grid);
    cell.title = hint;
    node('dt', cell, label);
    values[key] = node('dd', cell);
    values[key].dataset.metric = key;
  }
  node('small', body, 'HID Rust mede o despacho no host (p95), sem a rede.');
  function update(peerId, message) {
    const data = readNativeStats(message);
    if (data) samples.set(peerId, { data, at: now() });
    else samples.delete(peerId);
  }
  function show(peerId, mode) {
    section.hidden = !mode;
    const native = mode === 'native';
    title.textContent = native ? 'Nativo Rust (1× GPU)' : mode === 'compatible' ? 'Compatível WebView2' : '';
    body.hidden = route.hidden = !native;
    const cached = native && samples.get(peerId);
    const s = cached && now() - cached.at <= 5000 ? cached.data : null;
    route.textContent = s?.route || '—';
    values.encoder.textContent = s?.encoder || '—';
    values.encode_ms.textContent = format(s?.encode_ms, ' ms', 2);
    values.bitrate_mbps.textContent = format(s?.bitrate_mbps, ' Mbps', 2);
    values.fps.textContent = format(s?.fps);
    values.nacks_per_s.textContent = format(s?.nacks_per_s);
    values.hid_ms.textContent = format(s?.hid_ms, ' ms', 3);
  }
  return { update, show, clear: () => samples.clear() };
}
