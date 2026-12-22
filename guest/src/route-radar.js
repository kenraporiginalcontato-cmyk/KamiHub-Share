// KamiHub v1.5.0 — Radar Visual de Rota (Diagnóstico em 1 Toque)
// Classificador puro de saúde da rota + diálogo 16-bit com canvas animado
// e teste ativo de 3 segundos sobre estatísticas reais de WebRTC.

const GRADE_COLORS = Object.freeze({
  excelente: '#48e59b',
  boa: '#68e1fd',
  oscilando: '#f5c84c',
  critica: '#ff5d6b',
});

const GRADE_LABELS = Object.freeze({
  excelente: 'Excelente',
  boa: 'Boa',
  oscilando: 'Oscilando',
  critica: 'Crítica',
});

const PROBE_INTERVAL_MS = 300;
const PROBE_DURATION_MS = 3000;
const PROBE_STEPS = Math.round(PROBE_DURATION_MS / PROBE_INTERVAL_MS);

function finiteNonNeg(value) {
  if (value === null || value === undefined || value === '') return null;
  const num = Number(value);
  return Number.isFinite(num) && num >= 0 ? num : null;
}

function classifyRouteType(rawRoute) {
  const token = String(rawRoute ?? '').trim().toLowerCase();
  if (!token || token === 'connecting' || token === 'conectando' || token === 'new' || token === 'checking') {
    return { routeKind: 'connecting', routeLabel: 'Conectando...', isLan: false };
  }
  if (token === 'lan' || token === 'local' || token === 'host' || token.includes('lan') || token.includes('local')) {
    return { routeKind: 'p2p', routeLabel: 'LAN Local Direta (0 ms extra)', isLan: true };
  }
  if (
    token === 'relay' ||
    token === 'turn' ||
    token.includes('relay') ||
    token.includes('turn') ||
    token.includes('cloudflare')
  ) {
    return { routeKind: 'relay', routeLabel: 'Relay Cloudflare / TURN', isLan: false };
  }
  if (
    token === 'p2p' ||
    token === 'direct' ||
    token === 'direto' ||
    token === 'srflx' ||
    token === 'prflx' ||
    token.includes('p2p') ||
    token.includes('direct')
  ) {
    return { routeKind: 'p2p', routeLabel: 'P2P Direto (0 ms extra)', isLan: false };
  }
  return { routeKind: 'connecting', routeLabel: 'Conectando...', isLan: false };
}

/**
 * Classifica a saúde da rota com base em caminho, latência, jitter, FPS,
 * perda de pacotes e decodificação por hardware. Função 100% pura e testável no Node.
 */
export function classifyRouteHealth({
  route,
  rttMs,
  jitterMs,
  fps,
  packetLossPct,
  lossPct,
  hardwareDecode,
} = {}) {
  const { routeKind, routeLabel, isLan } = classifyRouteType(route);
  const rtt = finiteNonNeg(rttMs);
  const jitter = finiteNonNeg(jitterMs);
  const fpsVal = finiteNonNeg(fps);
  const loss = finiteNonNeg(packetLossPct !== undefined ? packetLossPct : lossPct);
  const hwDecode = typeof hardwareDecode === 'boolean' ? hardwareDecode : null;

  let grade = 'excelente';

  const isCritical =
    (loss !== null && loss >= 5) ||
    (rtt !== null && rtt >= 180) ||
    (jitter !== null && jitter >= 40) ||
    (fpsVal !== null && fpsVal > 0 && fpsVal < 15);

  const isOscillating =
    routeKind === 'connecting' ||
    (loss !== null && loss >= 1.5) ||
    (rtt !== null && rtt >= 85) ||
    (jitter !== null && jitter >= 15) ||
    (fpsVal !== null && fpsVal > 0 && fpsVal < 28);

  const isGood =
    routeKind === 'relay' ||
    (rtt !== null && rtt > 40) ||
    (jitter !== null && jitter > 6) ||
    (loss !== null && loss > 0.3) ||
    (fpsVal !== null && fpsVal > 0 && fpsVal < 48) ||
    hwDecode === false;

  if (isCritical) {
    grade = 'critica';
  } else if (isOscillating) {
    grade = 'oscilando';
  } else if (isGood) {
    grade = 'boa';
  } else {
    grade = 'excelente';
  }

  let summaryPt;
  if (routeKind === 'connecting') {
    summaryPt = 'Aguardando fechamento da rota segura KH02 com o Host...';
  } else if (grade === 'excelente') {
    summaryPt = isLan
      ? 'Rede local direta com resposta quase instantânea.'
      : 'Rota P2P direta e estável com ótima responsividade.';
  } else if (grade === 'boa') {
    summaryPt =
      routeKind === 'relay'
        ? 'Conectado via Relay TURN estável e pronto para cinema ou co-op.'
        : 'Rota direta estável com bom desempenho geral.';
  } else if (grade === 'oscilando') {
    summaryPt = 'Conexão com variação de rede; pode haver pequenas travadas.';
  } else {
    summaryPt = 'Rede congestionada ou instável; vídeo e controles podem atrasar.';
  }

  let tipPt;
  if (routeKind === 'connecting') {
    tipPt = 'Aguarde alguns segundos. Se demorar, confira o código da sala ou ative Relay no Host.';
  } else if (loss !== null && loss >= 5) {
    tipPt = 'Alta perda de pacotes: pause downloads em segundo plano, use cabo ou Wi-Fi 5 GHz.';
  } else if (jitter !== null && jitter >= 15) {
    tipPt = 'Oscilação no Wi-Fi: prefira rede 5 GHz ou aproxime-se do roteador.';
  } else if (rtt !== null && rtt >= 180) {
    tipPt = 'Atraso alto na rede: feche VPNs/downloads e verifique a distância até o roteador.';
  } else if (fpsVal !== null && fpsVal > 0 && fpsVal < 25) {
    tipPt = 'Fluidez baixa: feche abas pesadas no aparelho ou peça ao Host reduzir para 720p.';
  } else if (hwDecode === false) {
    tipPt = 'Decodificação em software ativa: prefira H.264 ou 720p para menos atraso e calor.';
  } else if (routeKind === 'relay') {
    tipPt = 'Usando Relay TURN para vencer bloqueio de rede/CGNAT.';
  } else if (grade === 'excelente') {
    tipPt = isLan
      ? 'Conexão perfeita em rede local (LAN) com atraso mínimo!'
      : 'Conexão perfeita em P2P direto!';
  } else {
    tipPt = 'Boa rota ativa. Para latência ainda menor em co-op, prefira Wi-Fi 5 GHz ou cabo.';
  }

  return {
    grade,
    color: GRADE_COLORS[grade],
    routeLabel,
    routeKind,
    summaryPt,
    tipPt,
  };
}

function percentile(sortedAsc, p) {
  if (!sortedAsc.length) return null;
  const idx = Math.min(sortedAsc.length - 1, Math.max(0, Math.ceil((p / 100) * sortedAsc.length) - 1));
  return sortedAsc[idx];
}

function average(values) {
  if (!values.length) return null;
  let sum = 0;
  for (const v of values) sum += v;
  return sum / values.length;
}

/**
 * Resume uma janela de amostras do teste ativo de 3 segundos.
 * Função pura e testável no Node.
 */
export function summarizeRouteProbe(samples) {
  const list = Array.isArray(samples) ? samples.filter((s) => s && typeof s === 'object') : [];
  const rtts = [];
  const jitters = [];
  const fpsList = [];
  const losses = [];
  const routeCounts = new Map();
  let hwDecodeSeen = null;

  for (const s of list) {
    const rtt = finiteNonNeg(s.rttMs);
    if (rtt !== null) rtts.push(rtt);

    const jit = finiteNonNeg(s.jitterMs);
    if (jit !== null) jitters.push(jit);

    const f = finiteNonNeg(s.fps);
    if (f !== null && f > 0) fpsList.push(f);

    const l = finiteNonNeg(s.packetLossPct !== undefined ? s.packetLossPct : s.lossPct);
    if (l !== null) losses.push(l);

    if (typeof s.hardwareDecode === 'boolean') {
      hwDecodeSeen = hwDecodeSeen === null ? s.hardwareDecode : hwDecodeSeen && s.hardwareDecode;
    }

    const rawRoute = String(s.route ?? 'connecting').trim().toLowerCase() || 'connecting';
    routeCounts.set(rawRoute, (routeCounts.get(rawRoute) || 0) + 1);
  }

  let dominantRoute = 'connecting';
  let bestCount = -1;
  for (const [k, count] of routeCounts.entries()) {
    if (count > bestCount || (count === bestCount && k !== 'connecting' && dominantRoute === 'connecting')) {
      dominantRoute = k;
      bestCount = count;
    }
  }

  rtts.sort((a, b) => a - b);
  const avgRttRaw = average(rtts);
  const p95RttRaw = percentile(rtts, 95);
  const avgJitterRaw = average(jitters);
  const avgFpsRaw = average(fpsList);
  const minFpsRaw = fpsList.length ? Math.min(...fpsList) : null;
  const avgLossRaw = average(losses);

  const avgRttMs = avgRttRaw === null ? null : Math.round(avgRttRaw * 10) / 10;
  const p95RttMs = p95RttRaw === null ? null : Math.round(p95RttRaw * 10) / 10;
  const avgJitterMs = avgJitterRaw === null ? null : Math.round(avgJitterRaw * 10) / 10;
  const avgFps = avgFpsRaw === null ? null : Math.round(avgFpsRaw);
  const minFps = minFpsRaw === null ? null : Math.round(minFpsRaw);
  const avgLossPct = avgLossRaw === null ? null : Math.round(avgLossRaw * 100) / 100;

  const health = classifyRouteHealth({
    route: dominantRoute,
    rttMs: p95RttMs ?? avgRttMs,
    jitterMs: avgJitterMs,
    fps: avgFps,
    packetLossPct: avgLossPct,
    hardwareDecode: hwDecodeSeen,
  });

  return {
    sampleCount: list.length,
    dominantRoute,
    avgRttMs,
    p95RttMs,
    avgJitterMs,
    minFps,
    avgFps,
    avgLossPct,
    health,
  };
}

/**
 * Extrai lista normalizada de peers de `GuestWebRtcClient.getPeers()`
 * ou `MediaEngine` (Desktop) sem depender do DOM.
 */
export function extractPeersFromClient(client) {
  if (!client || typeof client !== 'object') return [];
  if (typeof client.getPeers === 'function') {
    const raw = client.getPeers();
    if (Array.isArray(raw)) {
      return raw.map((p) => {
        const st = p?.stats && typeof p.stats === 'object' ? p.stats : {};
        return {
          id: String(p?.id || ''),
          name: String(p?.name || 'Participante'),
          connected: Boolean(p?.connected),
          streaming: Boolean(p?.streaming || p?.hasVideo),
          route: String(st.route || p?.route || 'connecting'),
          platform: String(p?.clientPlatform || p?.platform || ''),
          stats: {
            route: String(st.route || p?.route || 'connecting'),
            rttMs: finiteNonNeg(st.rttMs),
            jitterMs: finiteNonNeg(st.jitterMs),
            fps: finiteNonNeg(st.fps),
            packetLossPct: finiteNonNeg(st.packetLossPct !== undefined ? st.packetLossPct : st.lossPct),
            frameWidth: finiteNonNeg(st.frameWidth) || 0,
            frameHeight: finiteNonNeg(st.frameHeight) || 0,
            codec: String(st.codec || ''),
            bitrateMbps: finiteNonNeg(st.bitrateMbps),
            decodeMs: finiteNonNeg(st.decodeMs),
            bufferMs: finiteNonNeg(st.bufferMs),
            hardwareDecode: typeof st.hardwareDecode === 'boolean' ? st.hardwareDecode : null,
            focused: Boolean(st.focused),
            videoActive: Boolean(st.videoActive || p?.streaming || p?.hasVideo),
          },
        };
      });
    }
  }
  if (typeof client.getPeerStatsSnapshot === 'function') {
    const snap = client.getPeerStatsSnapshot();
    if (Array.isArray(snap)) {
      return snap.map((s) => ({
        id: String(s?.peerId || ''),
        name: String(s?.name || 'Participante'),
        connected: true,
        streaming: Boolean((Number(s?.fps) || 0) > 0),
        route: String(s?.route || 'connecting'),
        platform: String(s?.clientPlatform || 'desktop'),
        stats: {
          route: String(s?.route || 'connecting'),
          rttMs: finiteNonNeg(s?.rttMs),
          jitterMs: finiteNonNeg(s?.jitterMs),
          fps: finiteNonNeg(s?.fps),
          packetLossPct: finiteNonNeg(s?.packetLossPct !== undefined ? s.packetLossPct : s?.lossPct),
          frameWidth: finiteNonNeg(s?.frameWidth) || 0,
          frameHeight: finiteNonNeg(s?.frameHeight) || 0,
          codec: String(s?.codec || ''),
          bitrateMbps: finiteNonNeg(s?.bitrateMbps),
          decodeMs: finiteNonNeg(s?.decodeMs),
          bufferMs: finiteNonNeg(s?.bufferMs),
          hardwareDecode: typeof s?.hardwareDecode === 'boolean' ? s.hardwareDecode : null,
          focused: false,
          videoActive: Boolean((Number(s?.fps) || 0) > 0),
        },
      }));
    }
  }
  return [];
}

// -------------------- Formatação pt-BR --------------------

function fmtNum(val, suffix = '', maxDecimals = 1) {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  return val.toLocaleString('pt-BR', { maximumFractionDigits: maxDecimals }) + suffix;
}

function truncateLabel(raw, maxLen = 12) {
  const chars = Array.from(String(raw || '').trim());
  if (chars.length <= maxLen) return chars.join('');
  return chars.slice(0, maxLen - 1).join('') + '…';
}

function isLocalMobileDevice() {
  const ua = typeof navigator !== 'undefined' ? String(navigator.userAgent || '') : '';
  return /android|iphone|ipad|ipod|mobile/i.test(ua);
}

function pickPrimaryPeer(peers, client) {
  if (!peers.length) return null;
  const focused = peers.find((p) => p.stats.focused);
  if (focused) return focused;
  const streaming = peers.find((p) => p.streaming || p.stats.videoActive);
  if (streaming) return streaming;
  if (client?.roomOwnerPeerId) {
    const owner = peers.find((p) => p.id === client.roomOwnerPeerId);
    if (owner) return owner;
  }
  const connected = peers.find((p) => p.connected);
  return connected || peers[0];
}

// -------------------- Desenho 16-bit do Canvas --------------------

function drawPixelMonitor(c, x, y, screenFill, frameFill, outline) {
  c.fillStyle = outline;
  c.fillRect(x, y, 18, 13);
  c.fillStyle = frameFill;
  c.fillRect(x + 1, y + 1, 16, 11);
  c.fillStyle = screenFill;
  c.fillRect(x + 2, y + 2, 14, 8);
  c.fillStyle = '#ffffff';
  c.fillRect(x + 3, y + 3, 3, 1);
  c.fillRect(x + 3, y + 4, 1, 2);
  c.fillStyle = outline;
  c.fillRect(x + 7, y + 13, 4, 2);
  c.fillRect(x + 4, y + 15, 10, 2);
  c.fillStyle = frameFill;
  c.fillRect(x + 5, y + 15, 8, 1);
}

function drawPixelPhone(c, x, y, screenFill, frameFill, outline) {
  c.fillStyle = outline;
  c.fillRect(x, y, 12, 17);
  c.fillStyle = frameFill;
  c.fillRect(x + 1, y + 1, 10, 15);
  c.fillStyle = screenFill;
  c.fillRect(x + 2, y + 3, 8, 10);
  c.fillStyle = '#ffffff';
  c.fillRect(x + 3, y + 4, 2, 1);
  c.fillStyle = outline;
  c.fillRect(x + 5, y + 14, 2, 1);
}

function drawPixelCloud(c, cx, cy, tint, outline) {
  const x = Math.round(cx - 14);
  const y = Math.round(cy - 8);
  c.fillStyle = outline;
  c.fillRect(x + 6, y, 16, 15);
  c.fillRect(x + 2, y + 4, 24, 11);
  c.fillRect(x, y + 7, 28, 8);
  c.fillStyle = '#1b274b';
  c.fillRect(x + 7, y + 2, 14, 11);
  c.fillRect(x + 3, y + 5, 22, 8);
  c.fillRect(x + 2, y + 8, 24, 5);
  c.fillStyle = tint;
  c.fillRect(x + 7, y + 3, 6, 2);
  c.fillRect(x + 4, y + 6, 4, 2);
  c.fillRect(x + 10, y + 9, 8, 2);
}

function buildDiagramNodes(client, peers, isDesktop, primaryHealth) {
  const localName = truncateLabel(client?.displayName || 'Você', 11);
  const localMobile = !isDesktop && isLocalMobileDevice();

  if (isDesktop) {
    const hostNode = { name: localName || 'Host', role: 'HOST' };
    if (!peers.length) {
      return {
        host: hostNode,
        participants: [
          {
            name: 'Aguardando...',
            isMobile: false,
            rttMs: null,
            routeKind: 'connecting',
            color: GRADE_COLORS.oscilando,
            idle: true,
          },
        ],
      };
    }
    return {
      host: hostNode,
      participants: peers.slice(0, 4).map((p) => {
        const h = classifyRouteHealth({
          route: p.stats.route,
          rttMs: p.stats.rttMs,
          jitterMs: p.stats.jitterMs,
          fps: p.stats.fps,
          packetLossPct: p.stats.packetLossPct,
          hardwareDecode: p.stats.hardwareDecode,
        });
        return {
          name: truncateLabel(p.name, 11),
          isMobile: p.platform === 'mobile',
          rttMs: p.stats.rttMs,
          routeKind: h.routeKind,
          color: h.color,
          idle: false,
        };
      }),
    };
  }

  // Modo Convidado Web / Celular
  const ownerPeer =
    (client?.roomOwnerPeerId && peers.find((p) => p.id === client.roomOwnerPeerId)) ||
    pickPrimaryPeer(peers, client);
  const hostNode = {
    name: truncateLabel(ownerPeer?.name || 'Host', 11),
    role: 'HOST',
  };

  const participants = [
    {
      name: `${localName} (Você)`,
      isMobile: localMobile,
      rttMs: ownerPeer?.stats?.rttMs ?? null,
      routeKind: primaryHealth.routeKind,
      color: primaryHealth.color,
      idle: !ownerPeer,
    },
  ];

  for (const p of peers) {
    if (ownerPeer && p.id === ownerPeer.id) continue;
    if (participants.length >= 4) break;
    const h = classifyRouteHealth({
      route: p.stats.route,
      rttMs: p.stats.rttMs,
      jitterMs: p.stats.jitterMs,
      fps: p.stats.fps,
      packetLossPct: p.stats.packetLossPct,
      hardwareDecode: p.stats.hardwareDecode,
    });
    participants.push({
      name: truncateLabel(p.name, 11),
      isMobile: p.platform === 'mobile',
      rttMs: p.stats.rttMs,
      routeKind: h.routeKind,
      color: h.color,
      idle: false,
    });
  }

  return { host: hostNode, participants };
}

function paintRadarCanvas(canvas, snapshot, phase, isTerror) {
  const c = canvas.getContext('2d');
  if (!c) return;
  const W = canvas.width;
  const H = canvas.height;
  c.imageSmoothingEnabled = false;

  const bg = isTerror ? '#0a0407' : '#080e22';
  const grid = isTerror ? '#240c12' : '#132044';
  const panel = isTerror ? '#190a0f' : '#152044';
  const border = isTerror ? '#6e1822' : '#3a4e8c';
  const outline = '#05070f';
  const textLight = isTerror ? '#f7e8ea' : '#f4f1ff';
  const textMuted = isTerror ? '#dfadb5' : '#9adcf8';
  const gold = isTerror ? '#ff6b78' : '#f5c84c';

  // Fundo + grade retrô 16-bit
  c.fillStyle = bg;
  c.fillRect(0, 0, W, H);

  c.fillStyle = grid;
  for (let gx = 0; gx < W; gx += 16) c.fillRect(gx, 0, 1, H);
  for (let gy = 0; gy < H; gy += 16) c.fillRect(0, gy, W, 1);

  // Scanlines sutis
  c.fillStyle = 'rgba(0, 0, 0, 0.16)';
  for (let sy = 0; sy < H; sy += 4) c.fillRect(0, sy, W, 1);

  const { nodes, health, primaryStats } = snapshot;
  const hostBox = { x: 12, y: Math.round(H / 2 - 28), w: 112, h: 56 };
  const hostOutX = hostBox.x + hostBox.w;
  const hostMidY = Math.round(hostBox.y + hostBox.h / 2);

  const count = nodes.participants.length;
  const rightW = 122;
  const rightX = W - rightW - 12;
  const slotH = count === 1 ? 56 : count === 2 ? 48 : count === 3 ? 38 : 30;
  const totalSpan = count * slotH + (count - 1) * 6;
  const startY = Math.round((H - totalSpan) / 2);

  const midX = Math.round((hostOutX + rightX) / 2);
  const isRelay = health.routeKind === 'relay';
  const isConnecting = health.routeKind === 'connecting';

  // 1. Linhas de conexão + pulsos animados
  nodes.participants.forEach((part, idx) => {
    const py = Math.round(startY + idx * (slotH + 6) + slotH / 2);
    const linkColor = part.color || health.color;

    const p0x = hostOutX;
    const p0y = hostMidY;
    const p1x = midX;
    const p1y = hostMidY;
    const p2x = midX;
    const p2y = py;
    const p3x = rightX;
    const p3y = py;

    // Sombra escura da trilha
    c.fillStyle = outline;
    c.fillRect(p0x, p0y - 1, p1x - p0x + 2, 4);
    if (p1y !== p2y) {
      c.fillRect(p1x - 1, Math.min(p1y, p2y), 4, Math.abs(p2y - p1y) + 2);
    }
    c.fillRect(p2x, p2y - 1, p3x - p2x, 4);

    if (isConnecting || part.idle) {
      // Linha tracejada em estado conectando
      c.fillStyle = linkColor;
      const offset = Math.floor(phase * 24) % 12;
      for (let dx = offset; dx < p1x - p0x; dx += 12) {
        c.fillRect(p0x + dx, p0y, Math.min(6, p1x - p0x - dx), 2);
      }
      for (let dx = offset; dx < p3x - p2x; dx += 12) {
        c.fillRect(p2x + dx, p2y, Math.min(6, p3x - p2x - dx), 2);
      }
      if (p1y !== p2y) {
        const yMin = Math.min(p1y, p2y);
        const yLen = Math.abs(p2y - p1y);
        for (let dy = 0; dy < yLen; dy += 8) {
          c.fillRect(p1x, yMin + dy, 2, Math.min(4, yLen - dy));
        }
      }
    } else {
      // Trilha sólida acesa
      c.fillStyle = linkColor;
      c.fillRect(p0x, p0y, p1x - p0x + 1, 2);
      if (p1y !== p2y) {
        c.fillRect(p1x, Math.min(p1y, p2y), 2, Math.abs(p2y - p1y) + 2);
      }
      c.fillRect(p2x, p2y, p3x - p2x, 2);

      // Pulsos de sinal pixelados (Host -> Participante)
      const seg1 = Math.max(1, p1x - p0x);
      const seg2 = Math.abs(p2y - p1y);
      const seg3 = Math.max(1, p3x - p2x);
      const totalDist = seg1 + seg2 + seg3;

      for (let pulse = 0; pulse < 3; pulse += 1) {
        const t = (phase + pulse / 3 + idx * 0.13) % 1;
        let d = t * totalDist;
        let px;
        let pyPos;
        if (d <= seg1) {
          px = p0x + d;
          pyPos = p0y;
        } else if (d <= seg1 + seg2) {
          px = p1x;
          pyPos = p1y + Math.sign(p2y - p1y) * (d - seg1);
        } else {
          px = p2x + (d - seg1 - seg2);
          pyPos = p2y;
        }
        c.fillStyle = outline;
        c.fillRect(Math.round(px) - 3, Math.round(pyPos) - 3, 7, 7);
        c.fillStyle = '#ffffff';
        c.fillRect(Math.round(px) - 2, Math.round(pyPos) - 2, 5, 5);
        c.fillStyle = linkColor;
        c.fillRect(Math.round(px) - 1, Math.round(pyPos) - 1, 3, 3);
      }

      // Pulso de retorno sutil (Controle / ACK)
      const retT = (1 - ((phase * 0.75 + idx * 0.21) % 1));
      const retD = retT * totalDist;
      let rx;
      let ry;
      if (retD <= seg1) {
        rx = p0x + retD;
        ry = p0y;
      } else if (retD <= seg1 + seg2) {
        rx = p1x;
        ry = p1y + Math.sign(p2y - p1y) * (retD - seg1);
      } else {
        rx = p2x + (retD - seg1 - seg2);
        ry = p2y;
      }
      c.fillStyle = gold;
      c.fillRect(Math.round(rx) - 1, Math.round(ry) - 1, 3, 3);
    }
  });

  // 2. Nó central de Relay TURN (quando rota usa Relay)
  if (isRelay) {
    drawPixelCloud(c, midX, hostMidY, '#f5c84c', outline);
    c.font = 'bold 10px Consolas, monospace';
    c.textAlign = 'center';
    c.textBaseline = 'top';
    c.fillStyle = '#f5c84c';
    c.fillText('TURN', midX, hostMidY + 10);
  }

  // 3. Pílula central de rota + ms
  const shortRoute =
    health.routeKind === 'connecting'
      ? 'Conectando...'
      : isRelay
        ? 'Relay TURN'
        : health.routeLabel.startsWith('LAN')
          ? 'LAN Direta'
          : 'P2P Direto';
  const rttText =
    primaryStats?.rttMs != null ? `${Math.round(primaryStats.rttMs)} ms` : '';
  const pillText = rttText ? `${shortRoute} · ${rttText}` : shortRoute;

  c.font = 'bold 11px Consolas, monospace';
  const pillW = Math.min(204, Math.max(114, Math.ceil(c.measureText(pillText).width) + 18));
  const pillH = 22;
  const pillX = Math.round(midX - pillW / 2);
  const pillY = isRelay ? 12 : Math.round(H / 2 - 38);

  c.fillStyle = outline;
  c.fillRect(pillX + 2, pillY + 2, pillW, pillH);
  c.fillStyle = '#090f24';
  c.fillRect(pillX, pillY, pillW, pillH);
  c.strokeStyle = health.color;
  c.lineWidth = 2;
  c.strokeRect(pillX + 1, pillY + 1, pillW - 2, pillH - 2);
  c.fillStyle = health.color;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(pillText, midX, pillY + Math.round(pillH / 2) + 1);

  // 4. Caixa do Host (esquerda)
  c.fillStyle = outline;
  c.fillRect(hostBox.x + 3, hostBox.y + 3, hostBox.w, hostBox.h);
  c.fillStyle = panel;
  c.fillRect(hostBox.x, hostBox.y, hostBox.w, hostBox.h);
  c.strokeStyle = gold;
  c.lineWidth = 2;
  c.strokeRect(hostBox.x + 1, hostBox.y + 1, hostBox.w - 2, hostBox.h - 2);

  drawPixelMonitor(c, hostBox.x + 8, hostBox.y + 19, health.color, border, outline);

  c.textAlign = 'left';
  c.textBaseline = 'top';
  c.font = 'bold 10px Consolas, monospace';
  c.fillStyle = gold;
  c.fillText('HOST', hostBox.x + 32, hostBox.y + 12);

  c.font = 'bold 12px Consolas, monospace';
  c.fillStyle = textLight;
  c.fillText(truncateLabel(nodes.host.name, 10), hostBox.x + 32, hostBox.y + 27);

  // 5. Caixas dos Participantes (direita)
  nodes.participants.forEach((part, idx) => {
    const by = Math.round(startY + idx * (slotH + 6));
    const accent = part.color || health.color;

    c.fillStyle = outline;
    c.fillRect(rightX + 3, by + 3, rightW, slotH);
    c.fillStyle = panel;
    c.fillRect(rightX, by, rightW, slotH);
    c.strokeStyle = accent;
    c.lineWidth = 2;
    c.strokeRect(rightX + 1, by + 1, rightW - 2, slotH - 2);

    const iconY = Math.round(by + (slotH - 17) / 2);
    if (part.isMobile) {
      drawPixelPhone(c, rightX + 9, iconY, accent, border, outline);
    } else {
      drawPixelMonitor(c, rightX + 6, iconY, accent, border, outline);
    }

    const textX = rightX + 28;
    c.textAlign = 'left';
    c.textBaseline = 'middle';
    c.font = slotH >= 38 ? 'bold 12px Consolas, monospace' : 'bold 11px Consolas, monospace';
    c.fillStyle = textLight;

    if (slotH >= 38) {
      c.fillText(truncateLabel(part.name, 11), textX, by + Math.round(slotH * 0.36));
      c.font = '10px Consolas, monospace';
      c.fillStyle = textMuted;
      const sub = part.rttMs != null ? `${Math.round(part.rttMs)} ms` : (part.idle ? 'Aguardando' : 'Ativo');
      c.fillText(sub, textX, by + Math.round(slotH * 0.72));
    } else {
      c.fillText(truncateLabel(part.name, 11), textX, by + Math.round(slotH / 2) + 1);
    }
  });
}

// -------------------- Helpers DOM --------------------

function el(tag, className = '', text = '') {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

/**
 * Monta o Radar Visual de Rota compatível com `social-room.js`
 * (`ctx.toolbar`, `ctx.getClient`, `ctx.desktop`, `ctx.signal`, `ctx.closeToolbar`, `ctx.notify`)
 * e com abertura standalone via `open()` ou pelo botão injetado em `#guest-video-stats`.
 */
export function mountRouteRadar(ctx = {}) {
  const abort = new AbortController();
  const { signal } = abort;
  const getClient = typeof ctx.getClient === 'function' ? ctx.getClient : () => null;
  const isDesktop = Boolean(ctx.desktop);

  if (ctx.signal) {
    if (ctx.signal.aborted) {
      return { open() {}, refresh() {}, destroy() {} };
    }
    ctx.signal.addEventListener('abort', () => destroy(), { once: true });
  }

  // ---- 1. Botão no menu de ferramentas da sala (`ctx.toolbar`) ----
  let toolbarBtn = null;
  if (ctx.toolbar) {
    ctx.toolbar.querySelector('#rr-toolbar-btn')?.remove();
    toolbarBtn = el('button', 'rr-toolbar-btn', '📡 Radar de Rota');
    toolbarBtn.id = 'rr-toolbar-btn';
    toolbarBtn.type = 'button';
    toolbarBtn.title = 'Abrir diagnóstico visual da conexão em 1 toque';
    toolbarBtn.addEventListener('click', () => {
      ctx.closeToolbar?.();
      open();
    }, { signal });
    ctx.toolbar.append(toolbarBtn);
  }

  // ---- 2. Botão injetado em `#guest-video-stats` (se presente no DOM) ----
  let statsBridge = null;
  const videoStatsDialog = document.getElementById('guest-video-stats');
  if (videoStatsDialog) {
    videoStatsDialog.querySelector('.rr-stats-bridge')?.remove();
    statsBridge = el('div', 'rr-stats-bridge');
    const triggerBtn = el('button', 'rr-btn rr-btn-primary rr-stats-trigger', '📡 Abrir Radar Visual');
    triggerBtn.id = 'rr-stats-trigger-btn';
    triggerBtn.type = 'button';
    triggerBtn.addEventListener('click', () => {
      if (videoStatsDialog.open) videoStatsDialog.close();
      open();
    }, { signal });
    statsBridge.append(triggerBtn);
    videoStatsDialog.append(statsBridge);
  }

  // ---- 3. Diálogo modal `<dialog id="route-radar-dialog">` ----
  document.getElementById('route-radar-dialog')?.remove();

  const dialog = el('dialog', 'rr-dialog');
  dialog.id = 'route-radar-dialog';
  dialog.setAttribute('aria-labelledby', 'rr-dialog-title');

  const shell = el('div', 'rr-shell');

  const head = el('header', 'rr-head');
  const titleWrap = el('div', 'rr-title-wrap');
  const title = el('h2', 'rr-title', '📡 Radar Visual de Rota');
  title.id = 'rr-dialog-title';
  const gradePill = el('span', 'rr-grade-pill', 'Conectando');
  titleWrap.append(title, gradePill);

  const closeBtn = el('button', 'rr-btn rr-close-btn', 'Fechar ×');
  closeBtn.type = 'button';
  closeBtn.setAttribute('aria-label', 'Fechar Radar Visual de Rota');
  head.append(titleWrap, closeBtn);

  // Canvas 16-bit animado
  const stage = el('div', 'rr-stage');
  const canvas = el('canvas', 'rr-canvas');
  canvas.width = 480;
  canvas.height = 150;
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'Diagrama visual da rota de rede entre o Host e os participantes');
  stage.append(canvas);

  // 4 cartões de diagnóstico em pt-BR
  const grid = el('div', 'rr-grid');

  function makeCard(headingText, extraClass = '') {
    const card = el('article', extraClass ? `rr-card ${extraClass}` : 'rr-card');
    const h = el('h3', 'rr-card-title', headingText);
    const main = el('p', 'rr-card-main', '—');
    const sub = el('p', 'rr-card-sub', '');
    card.append(h, main, sub);
    grid.append(card);
    return { card, main, sub };
  }

  const cardPath = makeCard('Caminho');
  const cardLatency = makeCard('Atraso & Estabilidade');
  const cardVideo = makeCard('Fluidez de Vídeo');
  const cardTip = makeCard('Dica Rápida', 'rr-card-tip');

  // Ação de teste ativo de 3 segundos
  const probeBox = el('section', 'rr-probe-box');
  probeBox.setAttribute('aria-label', 'Teste ativo da rota por 3 segundos');

  const probeControls = el('div', 'rr-probe-controls');
  const probeBtn = el('button', 'rr-btn rr-btn-primary rr-probe-btn', '⚡ Testar Rota Agora (3s)');
  probeBtn.id = 'rr-probe-btn';
  probeBtn.type = 'button';
  const natDoctorBtn = el('button', 'rr-btn rr-nat-doctor-btn', '🩺 Por que não conecta?');
  natDoctorBtn.id = 'rr-nat-doctor-btn';
  natDoctorBtn.type = 'button';
  natDoctorBtn.title = 'Executa teste real de NAT, CGNAT, UDP/STUN e Cloudflare TURN';
  const probeStatus = el('span', 'rr-probe-status', 'Mede 10 amostras reais em 3 segundos.');
  probeControls.append(probeBtn, natDoctorBtn, probeStatus);

  const progressWrap = el('div', 'rr-progress');
  progressWrap.hidden = true;
  progressWrap.setAttribute('role', 'progressbar');
  progressWrap.setAttribute('aria-valuemin', '0');
  progressWrap.setAttribute('aria-valuemax', '100');
  progressWrap.setAttribute('aria-valuenow', '0');
  const progressBar = el('div', 'rr-progress-bar');
  progressWrap.append(progressBar);

  const verdictEl = el('div', 'rr-verdict');
  verdictEl.hidden = true;
  verdictEl.setAttribute('role', 'status');
  verdictEl.setAttribute('aria-live', 'polite');

  const verdictHead = el('div', 'rr-verdict-head');
  const verdictBadge = el('span', 'rr-verdict-badge');
  const verdictTime = el('span', 'rr-verdict-time');
  verdictHead.append(verdictBadge, verdictTime);

  const verdictMetrics = el('dl', 'rr-verdict-metrics');
  function makeMetric(label) {
    const row = el('div', 'rr-metric-cell');
    const dt = el('dt', '', label);
    const dd = el('dd', '', '—');
    row.append(dt, dd);
    verdictMetrics.append(row);
    return dd;
  }
  const vmRtt = makeMetric('RTT médio / p95');
  const vmFps = makeMetric('FPS mín / médio');
  const vmLoss = makeMetric('Perda média');
  const vmRoute = makeMetric('Veredito da rota');

  const verdictTip = el('p', 'rr-verdict-tip');
  verdictEl.append(verdictHead, verdictMetrics, verdictTip);

  probeBox.append(probeControls, progressWrap, verdictEl);

  shell.append(head, stage, grid, probeBox);
  dialog.append(shell);
  document.body.append(dialog);

  // ---- 4. Estado vivo, polling e animação ----
  let rafId = 0;
  let pollTimer = 0;
  let probeTimer = 0;
  let probeRunning = false;
  let phase = 0;
  let lastFrameAt = 0;
  let currentSnapshot = null;

  function readLiveSnapshot() {
    const client = getClient();
    const peers = extractPeersFromClient(client);
    const primary = pickPrimaryPeer(peers, client);
    const st = primary?.stats || null;

    const health = classifyRouteHealth({
      route: st?.route || 'connecting',
      rttMs: st?.rttMs ?? null,
      jitterMs: st?.jitterMs ?? null,
      fps: st?.fps ?? null,
      packetLossPct: st?.packetLossPct ?? null,
      hardwareDecode: st?.hardwareDecode ?? null,
    });

    const nodes = buildDiagramNodes(client, peers, isDesktop, health);
    return { client, peers, primary, primaryStats: st, health, nodes };
  }

  function updateCards(snapshot) {
    const { health, primaryStats: st, peers } = snapshot;

    gradePill.textContent = GRADE_LABELS[health.grade] || 'Ativo';
    gradePill.style.borderColor = health.color;
    gradePill.style.color = health.color;
    cardTip.card.style.borderLeftColor = health.color;

    // Cartão 1: Caminho
    cardPath.main.textContent = health.routeLabel;
    cardPath.main.style.color = health.color;
    if (health.routeKind === 'p2p') {
      cardPath.sub.textContent = `Conexão direta sem servidor intermediário · ${peers.length} par${peers.length === 1 ? '' : 'es'}`;
    } else if (health.routeKind === 'relay') {
      cardPath.sub.textContent = 'Tráfego cifrado passando por Relay TURN (supera CGNAT/firewall)';
    } else {
      cardPath.sub.textContent = peers.length
        ? 'Estabelecendo candidatos ICE e rota mais curta...'
        : 'Entre em uma sala com participantes para medir a rota.';
    }

    // Cartão 2: Atraso & Estabilidade
    const rttStr = fmtNum(st?.rttMs, ' ms', 0);
    const jitterStr = fmtNum(st?.jitterMs, ' ms', 1);
    const lossStr = fmtNum(st?.packetLossPct, '%', 1);
    cardLatency.main.textContent = `RTT ${rttStr} · Jitter ${jitterStr}`;
    cardLatency.sub.textContent = `Perda de pacotes: ${lossStr}`;

    // Cartão 3: Fluidez de Vídeo
    if (st && (st.fps !== null || st.videoActive)) {
      const fpsStr = fmtNum(st.fps, ' FPS', 0);
      const resStr = st.frameWidth > 0 && st.frameHeight > 0 ? `${st.frameWidth}×${st.frameHeight}` : '';
      const parts = [fpsStr];
      if (resStr) parts.push(resStr);
      if (st.codec) parts.push(st.codec);
      cardVideo.main.textContent = parts.join(' · ');

      const detailParts = [];
      if (st.bitrateMbps !== null) detailParts.push(`Taxa ${fmtNum(st.bitrateMbps, ' Mbps', 1)}`);
      if (st.decodeMs !== null) detailParts.push(`Decode ${fmtNum(st.decodeMs, ' ms', 1)}`);
      if (st.hardwareDecode === true) detailParts.push('GPU (HW)');
      else if (st.hardwareDecode === false) detailParts.push('Software (CPU)');
      cardVideo.sub.textContent = detailParts.length
        ? detailParts.join(' · ')
        : 'Recebendo quadros de vídeo da sala.';
    } else {
      cardVideo.main.textContent = 'Sem vídeo ativo';
      cardVideo.sub.textContent = 'Quando o Host transmitir, FPS, resolução e decodificação aparecem aqui.';
    }

    // Cartão 4: Dica Rápida
    cardTip.main.textContent = health.tipPt;
    cardTip.sub.textContent = health.summaryPt;
  }

  function refresh() {
    if (signal.aborted) return;
    currentSnapshot = readLiveSnapshot();
    updateCards(currentSnapshot);
    const isTerror = document.documentElement.dataset.tema === 'terror';
    paintRadarCanvas(canvas, currentSnapshot, phase, isTerror);
  }

  function stopLoops() {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = 0;
    }
  }

  function cancelProbe() {
    if (probeTimer) {
      clearInterval(probeTimer);
      probeTimer = 0;
    }
    if (probeRunning) {
      probeRunning = false;
      probeBtn.disabled = false;
      probeBtn.textContent = '⚡ Testar Rota Agora (3s)';
      progressWrap.hidden = true;
    }
  }

  function animate(ts) {
    if (!dialog.open || signal.aborted) {
      rafId = 0;
      return;
    }
    const reduced =
      typeof matchMedia === 'function' &&
      matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (!lastFrameAt) lastFrameAt = ts;
    const dt = Math.min(100, Math.max(0, ts - lastFrameAt));
    lastFrameAt = ts;

    if (!reduced) {
      const rtt = currentSnapshot?.primaryStats?.rttMs;
      const speed = rtt != null && rtt > 120 ? 0.00032 : 0.00055;
      phase = (phase + dt * speed) % 1;
    }

    if (currentSnapshot) {
      const isTerror = document.documentElement.dataset.tema === 'terror';
      paintRadarCanvas(canvas, currentSnapshot, phase, isTerror);
    }

    if (!reduced) {
      rafId = requestAnimationFrame(animate);
    } else {
      rafId = 0;
    }
  }

  function startLoops() {
    stopLoops();
    lastFrameAt = 0;
    refresh();
    pollTimer = setInterval(() => {
      if (!dialog.open || signal.aborted) return stopLoops();
      refresh();
    }, 500);
    rafId = requestAnimationFrame(animate);
  }

  function runRouteProbe() {
    if (probeRunning || signal.aborted) return;
    probeRunning = true;
    probeBtn.disabled = true;
    probeBtn.textContent = '⚡ Testando rota...';
    progressWrap.hidden = false;
    progressBar.style.width = '0%';
    progressWrap.setAttribute('aria-valuenow', '0');
    probeStatus.textContent = 'Amostrando rota... 0%';

    const samples = [];
    let step = 0;

    function captureSample() {
      const snap = readLiveSnapshot();
      currentSnapshot = snap;
      updateCards(snap);
      const st = snap.primaryStats;
      samples.push({
        route: st?.route || 'connecting',
        rttMs: st?.rttMs ?? null,
        jitterMs: st?.jitterMs ?? null,
        fps: st?.fps ?? null,
        packetLossPct: st?.packetLossPct ?? null,
        hardwareDecode: st?.hardwareDecode ?? null,
      });
    }

    function finishProbe() {
      clearInterval(probeTimer);
      probeTimer = 0;
      probeRunning = false;
      probeBtn.disabled = false;
      probeBtn.textContent = '⚡ Testar Rota Agora (3s)';
      progressWrap.hidden = true;

      const summary = summarizeRouteProbe(samples);
      const stamp = new Date().toLocaleTimeString('pt-BR', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });

      const gradeText = GRADE_LABELS[summary.health.grade] || 'Concluído';
      verdictBadge.textContent = `Veredito: ${gradeText}`;
      verdictBadge.style.color = summary.health.color;
      verdictBadge.style.borderColor = summary.health.color;
      verdictEl.style.borderLeftColor = summary.health.color;
      verdictTime.textContent = `Testado às ${stamp}`;

      vmRtt.textContent =
        summary.avgRttMs !== null
          ? `${fmtNum(summary.avgRttMs, ' ms', 1)} / p95 ${fmtNum(summary.p95RttMs, ' ms', 1)}`
          : '—';
      vmFps.textContent =
        summary.avgFps !== null
          ? `${summary.minFps} / ${summary.avgFps} FPS`
          : 'Sem vídeo ativo';
      vmLoss.textContent = fmtNum(summary.avgLossPct, '%', 2);
      vmRoute.textContent = summary.health.routeLabel;
      verdictTip.textContent = summary.health.tipPt;

      verdictEl.hidden = false;
      probeStatus.textContent = `Teste concluído às ${stamp} (${summary.sampleCount} amostras).`;
      ctx.notify?.(`Radar: ${gradeText} · ${summary.health.routeLabel}`);
    }

    captureSample();
    probeTimer = setInterval(() => {
      if (!dialog.open || signal.aborted) {
        cancelProbe();
        return;
      }
      step += 1;
      captureSample();
      const pct = Math.min(100, Math.round((step / PROBE_STEPS) * 100));
      progressBar.style.width = `${pct}%`;
      progressWrap.setAttribute('aria-valuenow', String(pct));
      probeStatus.textContent = `Amostrando rota... ${pct}%`;
      if (step >= PROBE_STEPS) {
        finishProbe();
      }
    }, PROBE_INTERVAL_MS);
  }

  let natDoctorHandler = typeof ctx.onOpenNatDoctor === 'function' ? ctx.onOpenNatDoctor : null;
  let fallbackDoctor = null;

  async function openNatDoctor() {
    if (signal.aborted) return;
    const snap = readLiveSnapshot();
    if (dialog.open) dialog.close();
    if (typeof natDoctorHandler === 'function') {
      natDoctorHandler(snap);
      return;
    }
    try {
      if (!fallbackDoctor) {
        const { createNatDoctor } = await import('./nat-doctor.js?v=192');
        fallbackDoctor = createNatDoctor({
          mode: isDesktop ? 'host' : 'guest',
          getRouteSnapshot: () => {
            const live = readLiveSnapshot();
            return {
              route: live.health?.routeKind || 'connecting',
              rttMs: live.primaryStats?.rttMs ?? null,
              turnReady: live.health?.routeKind === 'relay',
              turnEnabled: live.health?.routeKind === 'relay',
              wssReachable: live.peers.length > 0 ? true : undefined,
            };
          },
        });
      }
      fallbackDoctor.open();
    } catch {}
  }

  probeBtn.addEventListener('click', runRouteProbe, { signal });
  natDoctorBtn.addEventListener('click', openNatDoctor, { signal });
  closeBtn.addEventListener('click', () => dialog.close(), { signal });
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) dialog.close();
  }, { signal });
  dialog.addEventListener('close', () => {
    stopLoops();
    cancelProbe();
  }, { signal });

  function open() {
    if (signal.aborted) return;
    if (!dialog.open) {
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
    }
    startLoops();
  }

  function destroy() {
    if (signal.aborted) return;
    stopLoops();
    cancelProbe();
    abort.abort();
    fallbackDoctor?.destroy?.();
    fallbackDoctor = null;
    if (dialog.open) {
      try {
        dialog.close();
      } catch {
        dialog.removeAttribute('open');
      }
    }
    dialog.remove();
    toolbarBtn?.remove();
    statsBridge?.remove();
  }

  return {
    open,
    refresh,
    destroy,
    setNatDoctorHandler(fn) {
      natDoctorHandler = typeof fn === 'function' ? fn : null;
    },
  };
}
