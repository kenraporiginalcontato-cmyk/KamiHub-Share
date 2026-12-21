// KamiHub v1.8.0 — Assistente "Por que meu amigo não conecta?" (NAT / CGNAT / TURN Doctor)
// Classificador puro de NAT/CGNAT/UDP/WSS/TURN + diagnóstico real via Rust (/api/network-diagnose)
// no Desktop e via WebRTC ICE dual-STUN no Link Web / Android APK.
// DOM 100% construído via createElement/textContent (sem injeção de markup).

const PROBE_TIMEOUT_MS = 4500;
const PROGRESS_TARGET_MS = 5000;

const STUN_CLOUDFLARE = 'stun:stun.cloudflare.com:3478';
const STUN_GOOGLE = 'stun:stun.l.google.com:19302';

/**
 * Verifica se um endereço IPv4 pertence à faixa RFC 6598 de CGNAT (100.64.0.0/10).
 */
export function isCgnatIp(ip) {
  if (typeof ip !== 'string') return false;
  const match = ip.trim().match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!match) return false;
  const a = Number(match[1]);
  const b = Number(match[2]);
  const c = Number(match[3]);
  const d = Number(match[4]);
  if (a > 255 || b > 255 || c > 255 || d > 255) return false;
  return a === 100 && b >= 64 && b <= 127;
}

function parseEndpoint(ep) {
  if (!ep) return null;
  if (typeof ep === 'string') {
    const trimmed = ep.trim();
    if (!trimmed) return null;
    if (trimmed.startsWith('[')) {
      const m = trimmed.match(/^\[([^\]]+)\](?::(\d+))?$/);
      if (!m) return null;
      return { ip: m[1].trim(), port: m[2] ? Number(m[2]) : 0 };
    }
    const lastColon = trimmed.lastIndexOf(':');
    if (lastColon > 0 && trimmed.indexOf(':') === lastColon) {
      const ip = trimmed.slice(0, lastColon).trim();
      const port = Number(trimmed.slice(lastColon + 1));
      return ip ? { ip, port: Number.isFinite(port) && port > 0 ? port : 0 } : null;
    }
    return { ip: trimmed, port: 0 };
  }
  if (typeof ep === 'object') {
    const rawIp = ep.ip ?? ep.address ?? ep.publicIp ?? ep.public_ip ?? ep.host ?? '';
    const ip = typeof rawIp === 'string' ? rawIp.trim() : '';
    if (!ip) return null;
    const rawPort = ep.port ?? ep.publicPort ?? ep.public_port ?? 0;
    const port = Number.isFinite(Number(rawPort)) && Number(rawPort) > 0 ? Number(rawPort) : 0;
    return { ip, port };
  }
  return null;
}

function formatEndpoint(ep) {
  if (!ep) return 'Sem resposta';
  return ep.port > 0 ? `${ep.ip}:${ep.port}` : ep.ip;
}

/**
 * Faz o parse seguro de uma linha `candidate:...` de SDP WebRTC ICE.
 */
export function parseIceCandidateLine(line) {
  if (typeof line !== 'string' || !line.includes('candidate:')) return null;
  const parts = line.trim().split(/\s+/);
  const candIdx = parts.findIndex((p) => p.startsWith('candidate:'));
  if (candIdx < 0 || parts.length < candIdx + 8) return null;
  const protocol = String(parts[candIdx + 2] || '').toLowerCase();
  const address = String(parts[candIdx + 4] || '').trim();
  const port = Number(parts[candIdx + 5]);
  const typIdx = parts.indexOf('typ', candIdx + 6);
  const type = typIdx >= 0 && parts[typIdx + 1] ? String(parts[typIdx + 1]).toLowerCase() : '';
  if (!address || !Number.isFinite(port) || !type) return null;
  return { protocol, address, port, type };
}

/**
 * Classifica o resultado de rede (STUN A/B, IP local, UDP, WSS e Cloudflare TURN)
 * em um diagnóstico amigável em pt-BR. Função 100% pura e testável no Node.
 */
export function classifyNatResult({
  stunA = null,
  stunB = null,
  localIp = null,
  udpOk,
  turnEnabled = false,
  turnReady = false,
  wssReachable,
  cgnatDetected = false,
} = {}) {
  const epA = parseEndpoint(stunA);
  const epB = parseEndpoint(stunB);
  const cleanLocalIp = typeof localIp === 'string' && localIp.trim() && !localIp.endsWith('.local')
    ? localIp.trim()
    : null;
  const hasAnyStun = Boolean(epA || epB);
  const effectiveUdpOk = typeof udpOk === 'boolean' ? udpOk : hasAnyStun;
  const bothStun = Boolean(epA && epB);
  const turnOn = Boolean(turnEnabled || turnReady);
  const relayOk = Boolean(turnReady);

  const differentPublicIps = bothStun && epA.ip !== epB.ip;
  const samePublicIp = bothStun && epA.ip === epB.ip;
  const differentPorts = samePublicIp && epA.port > 0 && epB.port > 0 && epA.port !== epB.port;

  const isCgnat = Boolean(
    cgnatDetected ||
    isCgnatIp(cleanLocalIp) ||
    isCgnatIp(epA?.ip) ||
    isCgnatIp(epB?.ip) ||
    differentPublicIps,
  );

  const isSymmetric = !isCgnat && differentPorts;
  const isOpenDirect = Boolean(
    effectiveUdpOk &&
    hasAnyStun &&
    !isCgnat &&
    !isSymmetric &&
    cleanLocalIp &&
    (epA?.ip === cleanLocalIp || epB?.ip === cleanLocalIp),
  );

  let verdict = 'ready';
  let natType = isOpenDirect ? 'open' : 'cone';
  let title = '✅ P2P Direto Pronto';
  let summary = '';

  if (!effectiveUdpOk || !hasAnyStun) {
    verdict = 'udp-blocked';
    natType = 'udp-blocked';
    title = '❌ UDP Bloqueado';
    summary = relayOk
      ? 'O tráfego UDP direto está bloqueado nesta rede/firewall, mas o Cloudflare TURN está ativo e pode conectar via porta segura.'
      : 'Seu firewall, antivírus ou rede (4G/empresa/escola) está bloqueando pacotes UDP (STUN). Sem UDP ou TURN, seus amigos não conseguem fechar vídeo e voz.';
  } else if (isCgnat) {
    verdict = 'cgnat';
    natType = 'cgnat';
    title = '⚠️ CGNAT Detectado';
    summary = relayOk
      ? 'Sua operadora usa CGNAT (IP compartilhado), mas o Cloudflare TURN já está pronto e vai conectar seus amigos automaticamente!'
      : 'Sua operadora usa CGNAT (IP compartilhado pela internet). Sem o Cloudflare TURN gratuito ativado no Host, amigos em outras redes podem travar em "Conectando...".';
  } else if (isSymmetric) {
    verdict = 'symmetric';
    natType = 'symmetric';
    title = '⚠️ NAT Simétrico';
    summary = relayOk
      ? 'Seu roteador usa NAT Simétrico (muda a porta a cada servidor), mas o Cloudflare TURN já está pronto para fazer a ponte!'
      : 'Seu roteador muda a porta UDP para cada destino (NAT Simétrico). Quando dois amigos têm NAT Simétrico, o P2P direto não fecha sem Cloudflare TURN.';
  } else if (wssReachable === false) {
    verdict = 'wss-blocked';
    natType = isOpenDirect ? 'open' : 'cone';
    title = '❌ Sinalização WSS Bloqueada';
    summary = 'Sua rede aceita UDP normalmente, mas a conexão com o servidor de sinalização (WSS) falhou. Sem sinalização, a sala não encontra os amigos.';
  } else {
    verdict = 'ready';
    natType = isOpenDirect ? 'open' : 'cone';
    title = '✅ P2P Direto Pronto';
    if (isOpenDirect) {
      summary = 'Sua rede tem IP público direto e UDP aberto — conexões P2P fecham direto com latência mínima!';
    } else if (bothStun) {
      summary = 'Sua rede usa NAT amigável (Cone) com mesma porta nos dois testes STUN. Seus amigos conseguem conectar direto em P2P!';
    } else {
      summary = 'UDP/STUN está passando! Apenas um servidor STUN respondeu neste teste, mas sua rede parece pronta para P2P direto.';
    }
  }

  const checks = [
    {
      id: 'udp',
      label: 'UDP / STUN',
      status: effectiveUdpOk && bothStun ? 'ok' : effectiveUdpOk && hasAnyStun ? 'warn' : 'fail',
      detail: effectiveUdpOk && bothStun
        ? '2 de 2 servidores STUN responderam normalmente.'
        : effectiveUdpOk && hasAnyStun
          ? '1 de 2 servidores STUN respondeu (possível perda ou bloqueio parcial).'
          : 'Nenhuma resposta UDP nos servidores STUN (bloqueado por firewall ou rede).',
    },
    {
      id: 'public-ip',
      label: 'IP Público & Portas',
      status: !hasAnyStun ? 'fail' : (differentPublicIps || differentPorts || !bothStun) ? 'warn' : 'ok',
      detail: bothStun
        ? `STUN A: ${formatEndpoint(epA)} · STUN B: ${formatEndpoint(epB)}`
        : hasAnyStun
          ? `Observado: ${formatEndpoint(epA || epB)} (segundo STUN sem resposta)`
          : 'Não foi possível descobrir IP público via STUN.',
    },
    {
      id: 'cgnat',
      label: 'CGNAT',
      status: isCgnat ? 'warn' : hasAnyStun ? 'ok' : 'warn',
      detail: isCgnat
        ? (differentPublicIps
          ? 'IP público mudou entre STUN A e STUN B (típico de CGNAT multi-IP).'
          : isCgnatIp(cleanLocalIp)
            ? `IP local na faixa CGNAT RFC 6598 (${cleanLocalIp}).`
            : 'Faixa de IP compartilhado (CGNAT) detectada pela operadora.')
        : hasAnyStun
          ? (cleanLocalIp ? `Sem indício de CGNAT (IP local ${cleanLocalIp}).` : 'Sem indício de CGNAT nos dois servidores STUN.')
          : 'Inconclusivo porque o UDP está bloqueado.',
    },
    {
      id: 'wss',
      label: 'Sinalização WSS',
      status: wssReachable === true ? 'ok' : wssReachable === false ? 'fail' : 'warn',
      detail: wssReachable === true
        ? 'Brokers de sinalização WSS alcançáveis.'
        : wssReachable === false
          ? 'Não foi possível alcançar a sinalização WSS (porta 443/8084/8884 bloqueada ou sem internet).'
          : 'Verificado apenas durante a sala ativa.',
    },
    {
      id: 'turn',
      label: 'Cloudflare TURN',
      status: relayOk ? 'ok' : (verdict === 'ready' && !turnOn) ? 'ok' : 'warn',
      detail: relayOk
        ? 'Ativo e pronto para fazer ponte automática se o P2P falhar!'
        : turnOn
          ? 'Configurado, mas o teste de Relay não respondeu — confira as chaves do Cloudflare TURN.'
          : verdict === 'ready'
            ? 'Desativado (opcional na sua rede, mas ajuda amigos em 4G/CGNAT).'
            : 'Desativado — ativar o Cloudflare TURN gratuito resolve esse bloqueio!',
    },
  ];

  const steps = [];
  if (verdict === 'cgnat' || verdict === 'symmetric') {
    if (!relayOk) {
      steps.push('Ative o Cloudflare TURN gratuito clicando em "⚡ Abrir Cloudflare TURN" (o Host e os amigos passam a conectar em 1 clique).');
    } else {
      steps.push('Seu Cloudflare TURN já está pronto! Se um amigo ainda não conectar, peça para ele atualizar a página ou entrar de novo na sala.');
    }
    steps.push('Se vocês estiverem no mesmo Wi-Fi, certifique-se de que "Isolamento de AP / Rede de Convidados" está desligado no roteador.');
    steps.push('No roteador de casa, ativar UPnP pode melhorar a chance de P2P direto com menor latência.');
  } else if (verdict === 'udp-blocked') {
    steps.push('Libere o KamiHub no Firewall do Windows (redes Privadas e Públicas) e pause VPNs ou antivírus que filtrem tráfego UDP.');
    if (!relayOk) {
      steps.push('Ative o Cloudflare TURN gratuito ("⚡ Abrir Cloudflare TURN") para atravessar redes restritas via TCP/TLS 443.');
    }
    steps.push('No celular ou notebook, teste alternar entre Wi-Fi e dados móveis (4G/5G) para confirmar se a rede atual bloqueia UDP.');
  } else if (verdict === 'wss-blocked') {
    steps.push('Verifique sua conexão com a internet e se não há proxy/VPN bloqueando WebSockets seguros (WSS).');
    steps.push('Tente recarregar o KamiHub ou reiniciar o roteador e teste novamente.');
  } else {
    steps.push('Sua rede já está pronta para P2P direto! Se o amigo não conecta, o bloqueio (CGNAT/NAT Simétrico) provavelmente está na rede DELE.');
    if (!relayOk) {
      steps.push('Dica: ativar o Cloudflare TURN gratuito no Host garante conexão instantânea mesmo quando seu amigo estiver em 4G ou CGNAT.');
    }
    steps.push('Peça para o amigo abrir "📡 Radar de Rota → 🩺 Por que não conecta?" no aparelho dele para conferir a rede dele.');
  }

  return {
    verdict,
    natType,
    title,
    summary,
    checks,
    steps,
  };
}

/**
 * Normaliza respostas JSON tanto camelCase quanto snake_case do endpoint `/api/network-diagnose`.
 */
function normalizeApiPayload(raw) {
  if (!raw || typeof raw !== 'object') return {};
  return {
    stunA: raw.stunA ?? raw.stun_a ?? raw.stunCloudflare ?? raw.stun_cloudflare ?? null,
    stunB: raw.stunB ?? raw.stun_b ?? raw.stunGoogle ?? raw.stun_google ?? null,
    localIp: raw.localIp ?? raw.local_ip ?? null,
    udpOk: typeof raw.udpOk === 'boolean'
      ? raw.udpOk
      : typeof raw.udp_ok === 'boolean'
        ? raw.udp_ok
        : undefined,
    turnEnabled: Boolean(raw.turnEnabled ?? raw.turn_enabled ?? false),
    turnReady: Boolean(raw.turnReady ?? raw.turn_ready ?? false),
    wssReachable: typeof raw.wssReachable === 'boolean'
      ? raw.wssReachable
      : typeof raw.wss_reachable === 'boolean'
        ? raw.wss_reachable
        : undefined,
    cgnatDetected: Boolean(raw.cgnatDetected ?? raw.cgnat_detected ?? raw.cgnat ?? false),
  };
}

/**
 * Executa uma sonda real de WebRTC ICE no navegador com 2 servidores STUN distintos
 * (Cloudflare + Google) com limite de 4,5 segundos.
 */
async function probeBrowserNat(getRouteSnapshot) {
  const routeSnap = typeof getRouteSnapshot === 'function' ? (getRouteSnapshot() || {}) : {};

  if (typeof RTCPeerConnection === 'undefined') {
    return {
      stunA: null,
      stunB: null,
      localIp: null,
      udpOk: false,
      turnEnabled: Boolean(routeSnap.turnEnabled),
      turnReady: Boolean(routeSnap.turnReady),
      wssReachable: typeof routeSnap.wssReachable === 'boolean' ? routeSnap.wssReachable : undefined,
      sourceNote: 'WebRTC indisponível neste navegador.',
    };
  }

  let pc = null;
  let timer = null;
  let stunA = null;
  let stunB = null;
  let localIp = null;
  let relaySeen = false;
  const fallbackSrflx = [];

  try {
    pc = new RTCPeerConnection({
      iceServers: [
        { urls: STUN_CLOUDFLARE },
        { urls: STUN_GOOGLE },
      ],
    });
    pc.createDataChannel('kh-nat-probe');

    await new Promise((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve();
      };

      timer = setTimeout(done, PROBE_TIMEOUT_MS);

      pc.onicecandidate = (event) => {
        const cand = event?.candidate;
        if (!cand) {
          done();
          return;
        }
        const parsed = parseIceCandidateLine(cand.candidate || '');
        const type = cand.type || parsed?.type || '';
        const address = cand.address || parsed?.address || '';
        const port = Number.isFinite(cand.port) ? cand.port : (parsed?.port || 0);
        const url = String(cand.url || '').toLowerCase();

        if (type === 'host' && address && !address.endsWith('.local') && !localIp) {
          localIp = address;
        } else if (type === 'relay') {
          relaySeen = true;
        } else if (type === 'srflx' && address) {
          const ep = { ip: address, port };
          if (url.includes('cloudflare') && !stunA) {
            stunA = ep;
          } else if (url.includes('google') && !stunB) {
            stunB = ep;
          } else {
            fallbackSrflx.push(ep);
          }
          if (stunA && stunB) done();
        }
      };

      pc.onicegatheringstatechange = () => {
        if (pc && pc.iceGatheringState === 'complete') done();
      };

      pc.createOffer()
        .then((offer) => pc.setLocalDescription(offer))
        .catch(done);
    });
  } catch {
    // Falha controlada: classificação reporta UDP bloqueado.
  } finally {
    clearTimeout(timer);
    try { pc?.close(); } catch {}
  }

  for (const ep of fallbackSrflx) {
    if (!stunA) stunA = ep;
    else if (!stunB && (ep.ip !== stunA.ip || ep.port !== stunA.port)) stunB = ep;
  }

  const routeKind = String(routeSnap.route || routeSnap.routeKind || '').toLowerCase();
  const wssFromRoute = typeof routeSnap.wssReachable === 'boolean'
    ? routeSnap.wssReachable
    : (routeKind === 'p2p' || routeKind === 'relay' || routeKind === 'lan')
      ? true
      : undefined;

  return {
    stunA,
    stunB,
    localIp,
    udpOk: Boolean(stunA || stunB),
    turnEnabled: Boolean(routeSnap.turnEnabled || relaySeen || routeKind === 'relay'),
    turnReady: Boolean(routeSnap.turnReady || relaySeen || routeKind === 'relay'),
    wssReachable: wssFromRoute,
    sourceNote: 'Teste WebRTC ICE real (STUN Cloudflare + Google).',
  };
}

/**
 * Formata um resumo limpo em texto pt-BR pronto para copiar e enviar no chat/WhatsApp.
 */
export function formatNatReportText(result, { mode = 'host', sourceNote = '' } = {}) {
  if (!result) return '';
  const lines = [
    `KamiHub · Diagnóstico de Rede (${mode === 'host' ? 'Host PC' : 'Convidado'})`,
    `Resultado: ${result.title} [${result.natType}]`,
    result.summary,
    '',
    'Checagens:',
    ...(result.checks || []).map((c) => `- ${c.label}: [${c.status.toUpperCase()}] ${c.detail}`),
    '',
    'Passos recomendados:',
    ...(result.steps || []).map((s, i) => `${i + 1}. ${s}`),
  ];
  if (sourceNote) lines.push('', `Fonte: ${sourceNote}`);
  return lines.join('\n');
}

function el(tag, className = '', text = '') {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

export function createNatDoctor({
  mode = 'host',
  apiUrl = '/api/network-diagnose',
  onOpenTurnConfig = null,
  getRouteSnapshot = null,
} = {}) {
  const hasDom = typeof document !== 'undefined';
  const abort = new AbortController();
  const { signal } = abort;

  let running = false;
  let progressTimer = null;
  let lastResult = null;
  let lastSourceNote = '';
  let copyResetTimer = null;

  let dialog = null;
  let progressBox = null;
  let progressLabel = null;
  let progressTrack = null;
  let progressBar = null;
  let progressSub = null;
  let resultWrap = null;
  let verdictBox = null;
  let verdictTitle = null;
  let verdictSummary = null;
  let verdictMeta = null;
  let checksWrap = null;
  let stepsList = null;
  let retryBtn = null;
  let turnBtn = null;
  let copyBtn = null;

  if (hasDom) {
    document.getElementById('kh-nat-doctor-dialog')?.remove();

    dialog = el('dialog', 'kh-nd-dialog');
    dialog.id = 'kh-nat-doctor-dialog';
    dialog.setAttribute('aria-labelledby', 'kh-nd-title');

    const shell = el('div', 'kh-nd-shell');

    const head = el('header', 'kh-nd-head');
    const titleWrap = el('div', 'kh-nd-title-wrap');
    const title = el('h2', 'kh-nd-title', '🩺 Por que meu amigo não conecta?');
    title.id = 'kh-nd-title';
    const modePill = el('span', 'kh-nd-mode-pill', mode === 'host' ? 'Host PC' : 'Convidado');
    titleWrap.append(title, modePill);

    const closeBtn = el('button', 'kh-nd-btn', 'Fechar ×');
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', 'Fechar diagnóstico de rede');
    closeBtn.addEventListener('click', () => close(), { signal });
    head.append(titleWrap, closeBtn);

    // Barra de progresso 16-bit de 5s
    progressBox = el('section', 'kh-nd-progress-box');
    progressBox.hidden = true;
    progressLabel = el('p', 'kh-nd-progress-label', 'Testando sua rede em tempo real...');
    progressTrack = el('div', 'kh-nd-progress-track');
    progressTrack.setAttribute('role', 'progressbar');
    progressTrack.setAttribute('aria-valuemin', '0');
    progressTrack.setAttribute('aria-valuemax', '100');
    progressTrack.setAttribute('aria-valuenow', '0');
    progressBar = el('div', 'kh-nd-progress-bar');
    progressTrack.append(progressBar);
    progressSub = el('p', 'kh-nd-progress-sub', 'Verificando UDP/STUN, IP público, CGNAT, WSS e Cloudflare TURN...');
    progressBox.append(progressLabel, progressTrack, progressSub);

    // Corpo do resultado
    resultWrap = el('div', 'kh-nd-result');
    resultWrap.hidden = true;

    verdictBox = el('section', 'kh-nd-verdict');
    verdictBox.setAttribute('role', 'status');
    verdictBox.setAttribute('aria-live', 'polite');
    verdictTitle = el('h3', 'kh-nd-verdict-title', '');
    verdictSummary = el('p', 'kh-nd-verdict-summary', '');
    verdictMeta = el('p', 'kh-nd-verdict-meta', '');
    verdictBox.append(verdictTitle, verdictSummary, verdictMeta);

    checksWrap = el('div', 'kh-nd-checks');

    const stepsBox = el('section', 'kh-nd-steps-box');
    const stepsHeading = el('h4', 'kh-nd-steps-heading', 'O que fazer agora');
    stepsList = el('ol', 'kh-nd-steps');
    stepsBox.append(stepsHeading, stepsList);

    resultWrap.append(verdictBox, checksWrap, stepsBox);

    // Ações
    const actions = el('footer', 'kh-nd-actions');

    retryBtn = el('button', 'kh-nd-btn', '🔄 Testar Novamente');
    retryBtn.type = 'button';
    retryBtn.addEventListener('click', () => runDiagnosis(), { signal });

    copyBtn = el('button', 'kh-nd-btn', '📋 Copiar Diagnóstico');
    copyBtn.type = 'button';
    copyBtn.disabled = true;
    copyBtn.addEventListener('click', () => copyReport(), { signal });

    actions.append(retryBtn, copyBtn);

    if (typeof onOpenTurnConfig === 'function') {
      turnBtn = el('button', 'kh-nd-btn is-primary', '⚡ Abrir Cloudflare TURN');
      turnBtn.type = 'button';
      turnBtn.addEventListener('click', () => {
        close();
        onOpenTurnConfig();
      }, { signal });
      actions.append(turnBtn);
    }

    shell.append(head, progressBox, resultWrap, actions);
    dialog.append(shell);
    document.body.append(dialog);

    dialog.addEventListener('click', (e) => {
      if (e.target === dialog) close();
    }, { signal });
    dialog.addEventListener('close', () => {
      stopProgress();
    }, { signal });
  }

  function stopProgress() {
    if (progressTimer) {
      clearInterval(progressTimer);
      progressTimer = null;
    }
  }

  function setProgress(pct, phaseText) {
    if (!progressBar || !progressTrack) return;
    const clamped = Math.max(0, Math.min(100, Math.round(pct)));
    progressBar.style.width = `${clamped}%`;
    progressTrack.setAttribute('aria-valuenow', String(clamped));
    if (phaseText && progressSub) progressSub.textContent = phaseText;
  }

  function renderResult(result, sourceNote) {
    lastResult = result;
    lastSourceNote = sourceNote || '';
    if (!hasDom || !resultWrap) return;

    verdictBox.classList.remove('is-ready', 'is-warn', 'is-fail');
    if (result.verdict === 'ready') verdictBox.classList.add('is-ready');
    else if (result.verdict === 'cgnat' || result.verdict === 'symmetric') verdictBox.classList.add('is-warn');
    else verdictBox.classList.add('is-fail');

    verdictTitle.textContent = result.title;
    verdictSummary.textContent = result.summary;
    const stamp = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    verdictMeta.textContent = sourceNote ? `${sourceNote} · ${stamp}` : `Diagnóstico concluído às ${stamp}`;

    checksWrap.replaceChildren();
    for (const check of result.checks || []) {
      const row = el('div', 'kh-nd-check-row');
      const badgeText = check.status === 'ok' ? 'OK' : check.status === 'warn' ? 'ATENÇÃO' : 'BLOQ';
      const badge = el('span', `kh-nd-badge is-${check.status}`, badgeText);
      const lbl = el('span', 'kh-nd-check-label', check.label);
      const det = el('span', 'kh-nd-check-detail', check.detail);
      row.append(badge, lbl, det);
      checksWrap.append(row);
    }

    stepsList.replaceChildren();
    for (const step of result.steps || []) {
      stepsList.append(el('li', '', step));
    }

    if (turnBtn) {
      const needsTurn = result.verdict !== 'ready';
      turnBtn.classList.toggle('is-primary', needsTurn);
      turnBtn.classList.toggle('is-accent', !needsTurn);
    }

    progressBox.hidden = true;
    resultWrap.hidden = false;
    copyBtn.disabled = false;
  }

  async function copyReport() {
    if (!lastResult) return false;
    const text = formatNatReportText(lastResult, { mode, sourceNote: lastSourceNote });
    let copied = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        copied = true;
      }
    } catch {}
    if (!copied && hasDom) {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.append(ta);
        ta.select();
        copied = document.execCommand('copy');
        ta.remove();
      } catch {}
    }
    if (copyBtn) {
      clearTimeout(copyResetTimer);
      copyBtn.textContent = copied ? '✓ Copiado!' : '⚠ Não foi possível copiar';
      copyResetTimer = setTimeout(() => {
        if (copyBtn) copyBtn.textContent = '📋 Copiar Diagnóstico';
      }, 2000);
    }
    return copied;
  }

  async function runDiagnosis() {
    if (running) return lastResult;
    running = true;

    if (hasDom) {
      resultWrap.hidden = true;
      progressBox.hidden = false;
      retryBtn.disabled = true;
      copyBtn.disabled = true;
      setProgress(6, 'Consultando servidores STUN (Cloudflare e Google)...');
    }

    const startedAt = Date.now();
    stopProgress();
    if (hasDom) {
      progressTimer = setInterval(() => {
        const elapsed = Date.now() - startedAt;
        const pct = Math.min(94, 6 + (elapsed / PROGRESS_TARGET_MS) * 88);
        const phase = elapsed < 1600
          ? 'Consultando servidores STUN (Cloudflare e Google)...'
          : elapsed < 3300
            ? 'Comparando IP público, portas e checando CGNAT...'
            : 'Verificando Sinalização WSS e Cloudflare TURN...';
        setProgress(pct, phase);
      }, 120);
    }

    let rawInput = null;
    let sourceNote = '';

    try {
      if (mode === 'host' && typeof fetch === 'function') {
        try {
          const resp = await fetch(apiUrl, { method: 'GET', cache: 'no-store' });
          if (resp.ok) {
            const json = await resp.json();
            rawInput = normalizeApiPayload(json);
            sourceNote = 'Teste real no daemon local (STUN/WSS/TURN).';
          }
        } catch {
          // Fallback para sonda WebRTC local se o daemon não estiver disponível.
        }
      }

      if (!rawInput) {
        const probe = await probeBrowserNat(getRouteSnapshot);
        rawInput = probe;
        sourceNote = mode === 'host'
          ? 'Teste via WebRTC local (endpoint local indisponível).'
          : probe.sourceNote;
      }

      const result = classifyNatResult(rawInput);
      stopProgress();
      setProgress(100, 'Diagnóstico concluído!');
      renderResult(result, sourceNote);
      return result;
    } finally {
      stopProgress();
      running = false;
      if (retryBtn) retryBtn.disabled = false;
    }
  }

  function open() {
    if (!dialog || signal.aborted) return;
    if (!dialog.open) {
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
    }
    runDiagnosis();
  }

  function close() {
    stopProgress();
    if (!dialog || !dialog.open) return;
    try {
      dialog.close();
    } catch {
      dialog.removeAttribute('open');
    }
  }

  function isOpen() {
    return Boolean(dialog?.open);
  }

  function destroy() {
    stopProgress();
    clearTimeout(copyResetTimer);
    abort.abort();
    close();
    dialog?.remove();
  }

  return {
    open,
    close,
    runDiagnosis,
    isOpen,
    el: dialog,
    destroy,
  };
}
