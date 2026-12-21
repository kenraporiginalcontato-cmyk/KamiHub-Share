// Segundo Monitor & Ferramentas Avançadas do "Meu PC" (KamiHub v1.7.0 / Android v1.3.0).
// Construção 100% DOM-safe via createElement/textContent no padrão 16-bit.

const DIALOG_ID = 'rd-personal-tools-dialog';
const STYLE_ID = 'rd-personal-tools-style';
const MAX_TYPE_CHARS = 512;
const CONFIRM_WINDOW_MS = 4000;
const MOVE_WINDOW_COMBO = Object.freeze(['MetaLeft', 'ShiftLeft', 'ArrowRight']);

const STYLES = `
#${DIALOG_ID} {
  box-sizing: border-box;
  width: min(560px, 95vw);
  max-height: 90dvh;
  margin: auto;
  padding: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  background: var(--painel, #121B3A);
  color: var(--texto, #F4F1FF);
  border: 3px solid var(--contorno, #060A18);
  border-radius: 0;
  box-shadow: 0 0 0 2px var(--borda, #34447D), 6px 6px 0 var(--contorno, #060A18);
  font-family: var(--fonte-texto, 'VT323', monospace);
  font-size: 18px;
  line-height: 1.25;
}
#${DIALOG_ID}::backdrop {
  background: rgba(4, 7, 18, 0.82);
}
#${DIALOG_ID} * {
  box-sizing: border-box;
  border-radius: 0;
}
#${DIALOG_ID} .ptools-wrap {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px;
}
#${DIALOG_ID} .ptools-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-bottom: 8px;
  border-bottom: 2px solid var(--borda, #34447D);
}
#${DIALOG_ID} .ptools-title {
  margin: 0;
  font-family: var(--fonte-pixel, 'Press Start 2P', monospace);
  font-size: 11px;
  line-height: 1.45;
  color: var(--destaque-texto, #F7C53D);
  text-transform: uppercase;
}
#${DIALOG_ID} .ptools-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px;
  background: var(--noite, #0C1329);
  border: 2px solid var(--borda, #34447D);
  box-shadow: 3px 3px 0 var(--contorno, #060A18);
}
#${DIALOG_ID} .ptools-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px;
}
#${DIALOG_ID} .ptools-card h3 {
  margin: 0;
  font-family: var(--fonte-pixel, 'Press Start 2P', monospace);
  font-size: 9px;
  line-height: 1.4;
  color: var(--destaque-texto, #F7C53D);
  text-transform: uppercase;
}
#${DIALOG_ID} .ptools-badge {
  display: inline-flex;
  align-items: center;
  padding: 3px 7px;
  background: var(--painel, #121B3A);
  border: 2px solid var(--contorno, #060A18);
  color: var(--ciano, #9ADCF8);
  font-family: var(--fonte-pixel, 'Press Start 2P', monospace);
  font-size: 7.5px;
  text-transform: uppercase;
}
#${DIALOG_ID} .ptools-badge.is-active {
  background: var(--verde-escuro, #256B33);
  color: #E8FFE8;
  border-color: var(--verde, #3FA34D);
}
#${DIALOG_ID} .ptools-badge.is-warn {
  background: #4E3408;
  color: #FFE49E;
  border-color: var(--ouro, #F7C53D);
}
#${DIALOG_ID} .ptools-desc {
  margin: 0;
  font-size: 16px;
  color: #D2DCF5;
}
#${DIALOG_ID} .ptools-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
#${DIALOG_ID} .ptools-btn {
  appearance: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  min-height: 36px;
  padding: 5px 10px;
  background: var(--painel-claro, #1A2650);
  color: var(--texto, #F4F1FF);
  border: 2px solid var(--contorno, #060A18);
  box-shadow: 2px 2px 0 var(--contorno, #060A18);
  font-family: var(--fonte-texto, 'VT323', monospace);
  font-size: 18px;
  line-height: 1.1;
  cursor: pointer;
}
#${DIALOG_ID} .ptools-btn:active:not(:disabled) {
  transform: translate(1px, 1px);
  box-shadow: 1px 1px 0 var(--contorno, #060A18);
}
#${DIALOG_ID} .ptools-btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}
#${DIALOG_ID} .ptools-btn.is-primary {
  background: var(--ouro, #F7C53D);
  color: var(--sobre-ouro, #060A18);
  box-shadow: 2px 2px 0 var(--ouro-escuro, #B98712);
  font-weight: 700;
}
#${DIALOG_ID} .ptools-btn.is-accent {
  background: #224B96;
  color: #F4F7FF;
  border-color: var(--ciano, #9ADCF8);
}
#${DIALOG_ID} .ptools-btn.is-danger {
  background: var(--vermelho-escuro, #8E1B24);
  color: #FFFFFF;
  border-color: #FF7884;
}
#${DIALOG_ID} .ptools-btn.is-armed {
  background: var(--vermelho, #D22B2B);
  color: #FFFFFF;
  border-color: var(--luz-amarela, #FFE37A);
  font-weight: 700;
}
#${DIALOG_ID} .ptools-fallback {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px;
  background: #1B1530;
  border: 2px solid var(--ouro, #F7C53D);
  box-shadow: 2px 2px 0 var(--contorno, #060A18);
}
#${DIALOG_ID} .ptools-fallback[hidden],
#${DIALOG_ID} [hidden] {
  display: none !important;
}
#${DIALOG_ID} .ptools-windows {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}
#${DIALOG_ID} .ptools-textarea {
  width: 100%;
  min-height: 76px;
  padding: 7px 9px;
  resize: vertical;
  background: #070B1A;
  color: var(--texto, #F4F1FF);
  border: 2px solid var(--borda, #34447D);
  font-family: var(--fonte-texto, 'VT323', monospace);
  font-size: 19px;
  line-height: 1.2;
}
#${DIALOG_ID} .ptools-textarea:focus {
  outline: none;
  border-color: var(--ouro, #F7C53D);
}
#${DIALOG_ID} .ptools-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
}
#${DIALOG_ID} .ptools-check {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-height: 34px;
  cursor: pointer;
}
#${DIALOG_ID} .ptools-check input {
  width: 18px;
  height: 18px;
  accent-color: var(--ouro, #F7C53D);
  margin: 0;
}
#${DIALOG_ID} .ptools-counter {
  font-size: 15px;
  color: var(--ciano, #9ADCF8);
}
#${DIALOG_ID} .ptools-status {
  margin: 0;
  min-height: 20px;
  font-size: 16px;
  color: var(--ciano, #9ADCF8);
}
#${DIALOG_ID} .ptools-status.is-ok {
  color: #86EFAC;
}
#${DIALOG_ID} .ptools-status.is-error {
  color: #FF8E9E;
}
#${DIALOG_ID} .ptools-proc-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 5px;
}
#${DIALOG_ID} .ptools-proc-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 8px;
  background: var(--painel, #121B3A);
  border: 2px solid var(--contorno, #060A18);
}
#${DIALOG_ID} .ptools-proc-info {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
#${DIALOG_ID} .ptools-proc-name {
  font-size: 18px;
  color: var(--texto, #F4F1FF);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
#${DIALOG_ID} .ptools-proc-stats {
  font-size: 15px;
  color: var(--ciano, #9ADCF8);
}
#${DIALOG_ID} .ptools-proc-empty {
  padding: 8px;
  text-align: center;
  color: #B4C2E6;
  background: var(--painel, #121B3A);
  border: 1px dashed var(--borda, #34447D);
}
`;

function ensureStyle() {
  if (typeof document === 'undefined' || !document.head) return;
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = STYLES;
  document.head.append(style);
}

function el(parent, tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined && text !== null) node.textContent = text;
  if (parent) parent.append(node);
  return node;
}

function formatNumber(value, digits = 0) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '0';
  return digits > 0 ? n.toFixed(digits) : String(Math.round(n));
}

/**
 * Cria o modal 16-bit de Ferramentas Avançadas do "Meu PC":
 * 1) Celular como 2º Monitor (+ fallback de janela isolada sem SudoVDA)
 * 2) Digitação Simulada (Type Text até 512 chars)
 * 3) Top 5 Processos (CPU / RAM) com encerramento seguro em 2 cliques
 * 4) Emergência Vídeo (Win+Ctrl+Shift+B) em 2 cliques
 */
export function createPersonalToolsModal({
  sendPersonalOp = null,
  sendCombo = null,
  onSecondMonitorChanged = null,
  showToast = null,
} = {}) {
  const opFn = typeof sendPersonalOp === 'function' ? sendPersonalOp : null;
  const comboFn = typeof sendCombo === 'function' ? sendCombo : null;
  const monitorChangedFn = typeof onSecondMonitorChanged === 'function' ? onSecondMonitorChanged : null;
  const toastFn = typeof showToast === 'function' ? showToast : () => {};

  const secondMonitor = {
    active: false,
    mode: 'primary',
    virtualCreated: false,
    sudovdaAvailable: null,
    monitor: null,
    monitors: [],
    windows: [],
    selectedWindow: null,
    fallbackRequired: false,
    message: '',
  };

  function getSecondMonitorState() {
    return {
      active: secondMonitor.active,
      mode: secondMonitor.mode,
      virtualCreated: secondMonitor.virtualCreated,
      sudovdaAvailable: secondMonitor.sudovdaAvailable,
      monitor: secondMonitor.monitor ? { ...secondMonitor.monitor } : null,
      monitors: secondMonitor.monitors.map((m) => ({ ...m })),
      windows: secondMonitor.windows.map((w) => ({ ...w })),
      selectedWindow: secondMonitor.selectedWindow ? { ...secondMonitor.selectedWindow } : null,
      fallbackRequired: secondMonitor.fallbackRequired,
      message: secondMonitor.message,
    };
  }

  // Modo headless seguro para execução em Node `--test` sem DOM.
  if (typeof document === 'undefined' || !document.body) {
    let headlessOpen = false;
    return {
      open() { headlessOpen = true; },
      close() { headlessOpen = false; },
      isOpen() { return headlessOpen; },
      getSecondMonitorState,
      destroy() { headlessOpen = false; },
    };
  }

  ensureStyle();
  document.getElementById(DIALOG_ID)?.remove();

  const timers = new Set();
  const armedKills = new Map(); // pid -> { timer, btn }
  let gpuArmed = false;
  let gpuArmTimer = null;
  let destroyed = false;

  function scheduleTimer(fn, ms) {
    const id = setTimeout(() => {
      timers.delete(id);
      fn();
    }, ms);
    timers.add(id);
    return id;
  }

  function clearTimer(id) {
    if (!id) return;
    clearTimeout(id);
    timers.delete(id);
  }

  function clearAllTimers() {
    for (const id of timers) clearTimeout(id);
    timers.clear();
    armedKills.clear();
    gpuArmed = false;
    gpuArmTimer = null;
  }

  async function runOp(payload) {
    if (!opFn) {
      return { ok: false, error: 'Canal "Meu PC" indisponível no momento.' };
    }
    try {
      const result = await Promise.resolve(opFn(payload));
      if (result && typeof result === 'object') return result;
      return { ok: Boolean(result) };
    } catch (err) {
      return { ok: false, error: err?.message || 'Falha ao enviar comando ao PC.' };
    }
  }

  // -------------------- Construção DOM 16-bit (somente createElement/textContent) --------------------

  const dialog = document.createElement('dialog');
  dialog.id = DIALOG_ID;
  dialog.setAttribute('aria-labelledby', 'rd-ptools-title');

  const wrap = el(dialog, 'div', 'ptools-wrap');

  const head = el(wrap, 'div', 'ptools-head');
  const title = el(head, 'h2', 'ptools-title', '🛠 Ferramentas Meu PC');
  title.id = 'rd-ptools-title';
  const closeBtn = el(head, 'button', 'ptools-btn', 'Fechar ×');
  closeBtn.type = 'button';
  closeBtn.addEventListener('click', () => close());

  // ==================== Seção 1: Celular como 2º Monitor ====================
  const smCard = el(wrap, 'section', 'ptools-card');
  const smHead = el(smCard, 'div', 'ptools-card-head');
  el(smHead, 'h3', null, '📱 Celular como 2º Monitor');
  const smBadge = el(smHead, 'span', 'ptools-badge', 'Desligado');
  smBadge.setAttribute('role', 'status');

  el(
    smCard,
    'p',
    'ptools-desc',
    'Transforme o celular em uma segunda tela estendida do seu PC Windows para chat, navegador ou guias sem sair do jogo.',
  );

  const smRow = el(smCard, 'div', 'ptools-row');
  const smToggleBtn = el(smRow, 'button', 'ptools-btn is-primary', '📱 Ativar 2º Monitor');
  smToggleBtn.type = 'button';
  smToggleBtn.id = 'rd-sm-toggle-btn';
  smToggleBtn.setAttribute('aria-pressed', 'false');

  const smMoveBtn = el(smRow, 'button', 'ptools-btn is-accent', 'Win+Shift+→ Trazer Janela p/ Celular');
  smMoveBtn.type = 'button';
  smMoveBtn.id = 'rd-sm-move-window-btn';
  smMoveBtn.title = 'Envia Win+Shift+→ para mover a janela ativa do Windows para o 2º monitor';

  const smStatus = el(smCard, 'p', 'ptools-status', '');
  smStatus.setAttribute('role', 'status');

  const smFallback = el(smCard, 'div', 'ptools-fallback');
  smFallback.id = 'rd-sm-fallback-box';
  smFallback.hidden = true;
  const smFallbackText = el(
    smFallback,
    'p',
    'ptools-desc',
    'Seu PC possui apenas 1 monitor físico e o driver SudoVDA não está instalado. Você pode escolher uma janela isolada abaixo para acompanhar no celular, ou instalar o SudoVDA no PC para ativar a 2ª tela estendida.',
  );
  const smWindowsWrap = el(smFallback, 'div', 'ptools-windows');

  function setStatus(node, text, kind = '') {
    node.textContent = text || '';
    node.className = kind === 'ok'
      ? 'ptools-status is-ok'
      : kind === 'error'
        ? 'ptools-status is-error'
        : 'ptools-status';
  }

  function renderSecondMonitor() {
    if (secondMonitor.active) {
      const m = secondMonitor.monitor;
      const resLabel = m?.width && m?.height ? ` (${m.width}×${m.height})` : '';
      smBadge.textContent = `Ativo${resLabel}`;
      smBadge.className = 'ptools-badge is-active';
      smToggleBtn.textContent = '⏹ Desativar 2º Monitor';
      smToggleBtn.setAttribute('aria-pressed', 'true');
    } else if (secondMonitor.fallbackRequired) {
      smBadge.textContent = '1 monitor · sem SudoVDA';
      smBadge.className = 'ptools-badge is-warn';
      smToggleBtn.textContent = '📱 Ativar 2º Monitor';
      smToggleBtn.setAttribute('aria-pressed', 'false');
    } else {
      smBadge.textContent = 'Desligado';
      smBadge.className = 'ptools-badge';
      smToggleBtn.textContent = '📱 Ativar 2º Monitor';
      smToggleBtn.setAttribute('aria-pressed', 'false');
    }

    smFallback.hidden = !secondMonitor.fallbackRequired;
    smWindowsWrap.replaceChildren();
    if (secondMonitor.fallbackRequired) {
      if (secondMonitor.windows.length > 0) {
        for (const win of secondMonitor.windows) {
          const label = win.title || win.name || win.process_name || `Janela #${win.hwnd ?? '?'}`;
          const btn = el(smWindowsWrap, 'button', 'ptools-btn', `🪟 ${label.slice(0, 38)}`);
          btn.type = 'button';
          btn.addEventListener('click', () => {
            secondMonitor.selectedWindow = { ...win };
            setStatus(smStatus, `Janela isolada selecionada: ${label}`, 'ok');
            toastFn(`🪟 Janela selecionada: ${label}`);
            monitorChangedFn?.(getSecondMonitorState());
          });
        }
      } else {
        el(
          smWindowsWrap,
          'p',
          'ptools-desc',
          'Dica: no PC Host, escolha "Janela específica" na fonte de captura para enviar só um aplicativo para o celular.',
        );
      }
    }
  }

  smToggleBtn.addEventListener('click', async () => {
    if (smToggleBtn.disabled) return;
    const wantEnable = !secondMonitor.active;
    smToggleBtn.disabled = true;
    smBadge.textContent = wantEnable ? 'Ativando…' : 'Desativando…';
    setStatus(smStatus, wantEnable ? 'Verificando monitores e SudoVDA no PC…' : 'Voltando para o monitor principal…');

    const res = await runOp({
      op: 'second_monitor',
      monitor_op: wantEnable ? 'enable' : 'disable',
    });

    smToggleBtn.disabled = false;
    if (!res?.ok) {
      const msg = res?.error || res?.message || 'Não foi possível alterar o 2º monitor.';
      setStatus(smStatus, msg, 'error');
      toastFn(msg, true);
      renderSecondMonitor();
      return;
    }

    secondMonitor.active = Boolean(res.active);
    secondMonitor.mode = typeof res.mode === 'string' ? res.mode : (secondMonitor.active ? 'extended_monitor' : 'primary');
    secondMonitor.virtualCreated = Boolean(res.virtual_created ?? res.virtualCreated);
    secondMonitor.sudovdaAvailable = typeof res.sudovda_available === 'boolean'
      ? res.sudovda_available
      : typeof res.sudovdaAvailable === 'boolean'
        ? res.sudovdaAvailable
        : null;
    secondMonitor.monitor = res.monitor && typeof res.monitor === 'object' ? { ...res.monitor } : null;
    secondMonitor.monitors = Array.isArray(res.monitors) ? res.monitors.map((m) => ({ ...m })) : [];
    secondMonitor.windows = Array.isArray(res.windows) ? res.windows.map((w) => ({ ...w })) : [];
    secondMonitor.fallbackRequired = !secondMonitor.active && (
      secondMonitor.mode === 'window_fallback' ||
      (wantEnable && secondMonitor.sudovdaAvailable === false)
    );
    secondMonitor.message = res.message || '';

    if (secondMonitor.fallbackRequired && secondMonitor.message) {
      smFallbackText.textContent = `${secondMonitor.message} Selecione uma janela isolada abaixo para visualizar no celular.`;
    }

    const statusMsg = secondMonitor.message || (
      secondMonitor.active
        ? '2º Monitor ativo! Use Win+Shift+→ para trazer janelas para o celular.'
        : '2º Monitor desativado.'
    );
    setStatus(smStatus, statusMsg, secondMonitor.fallbackRequired ? '' : 'ok');
    toastFn(statusMsg);
    renderSecondMonitor();
    monitorChangedFn?.(getSecondMonitorState());
  });

  smMoveBtn.addEventListener('click', () => {
    if (!comboFn) {
      setStatus(smStatus, 'Atalho Win+Shift+→ indisponível: libere teclado remoto primeiro.', 'error');
      toastFn('Libere o teclado remoto para enviar Win+Shift+→.', true);
      return;
    }
    const ok = comboFn([...MOVE_WINDOW_COMBO]);
    if (ok === false) {
      setStatus(smStatus, 'Não foi possível enviar Win+Shift+→. Verifique a permissão de teclado.', 'error');
      toastFn('Verifique a permissão de teclado para usar Win+Shift+→.', true);
      return;
    }
    setStatus(smStatus, 'Atalho Win+Shift+→ enviado para a janela ativa do PC.', 'ok');
    toastFn('➡️ Win+Shift+→ enviado! Janela movida para o próximo monitor.');
  });

  // ==================== Seção 2: Digitação Simulada (Type Text) ====================
  const ttCard = el(wrap, 'section', 'ptools-card');
  const ttHead = el(ttCard, 'div', 'ptools-card-head');
  el(ttHead, 'h3', null, '⌨ Digitação Simulada (Type Text)');
  const ttCounter = el(ttHead, 'span', 'ptools-counter', `0 / ${MAX_TYPE_CHARS}`);

  el(
    ttCard,
    'p',
    'ptools-desc',
    'Digita cada caractere diretamente no Windows — ideal para campos de senha, terminais ou jogos que bloqueiam Ctrl+V.',
  );

  const ttInput = el(ttCard, 'textarea', 'ptools-textarea');
  ttInput.id = 'rd-type-text-input';
  ttInput.maxLength = MAX_TYPE_CHARS;
  ttInput.rows = 3;
  ttInput.placeholder = 'Digite ou cole aqui o texto para o PC digitar (máx. 512 caracteres)…';
  ttInput.setAttribute('aria-label', 'Texto para digitação simulada no PC');

  ttInput.addEventListener('input', () => {
    if (ttInput.value.length > MAX_TYPE_CHARS) {
      ttInput.value = ttInput.value.slice(0, MAX_TYPE_CHARS);
    }
    ttCounter.textContent = `${ttInput.value.length} / ${MAX_TYPE_CHARS}`;
  });

  const ttMeta = el(ttCard, 'div', 'ptools-meta');
  const ttEnterLabel = el(ttMeta, 'label', 'ptools-check');
  const ttEnterCheck = el(ttEnterLabel, 'input');
  ttEnterCheck.type = 'checkbox';
  ttEnterCheck.id = 'rd-type-text-enter';
  el(ttEnterLabel, 'span', null, 'Incluir Enter no final');

  const ttSendBtn = el(ttMeta, 'button', 'ptools-btn is-primary', '⌨ Digitar no PC');
  ttSendBtn.type = 'button';
  ttSendBtn.id = 'rd-type-text-btn';

  const ttStatus = el(ttCard, 'p', 'ptools-status', '');
  ttStatus.setAttribute('role', 'status');

  ttSendBtn.addEventListener('click', async () => {
    if (ttSendBtn.disabled) return;
    const text = ttInput.value.slice(0, MAX_TYPE_CHARS);
    if (!text.length) {
      setStatus(ttStatus, 'Digite ou cole um texto antes de enviar ao PC.', 'error');
      ttInput.focus();
      return;
    }
    ttSendBtn.disabled = true;
    setStatus(ttStatus, 'Digitando caracteres no PC…');
    const res = await runOp({
      op: 'type_text',
      text,
      append_enter: Boolean(ttEnterCheck.checked),
    });
    ttSendBtn.disabled = false;
    if (!res?.ok) {
      const msg = res?.error || res?.message || 'Falha ao simular digitação no PC.';
      setStatus(ttStatus, msg, 'error');
      toastFn(msg, true);
      return;
    }
    const msg = res.message || `${res.typed ?? text.length} caractere(s) digitado(s) no PC.`;
    setStatus(ttStatus, msg, 'ok');
    toastFn(`⌨ ${msg}`);
    ttInput.value = '';
    ttCounter.textContent = `0 / ${MAX_TYPE_CHARS}`;
  });

  // ==================== Seção 3: Top 5 Processos (CPU / RAM) ====================
  const procCard = el(wrap, 'section', 'ptools-card');
  const procHead = el(procCard, 'div', 'ptools-card-head');
  el(procHead, 'h3', null, '📊 Top 5 Processos (CPU / RAM)');
  const procRefreshBtn = el(procHead, 'button', 'ptools-btn is-accent', '↻ Atualizar');
  procRefreshBtn.type = 'button';
  procRefreshBtn.id = 'rd-proc-refresh-btn';

  const procStatus = el(procCard, 'p', 'ptools-status', '');
  procStatus.setAttribute('role', 'status');

  const procList = el(procCard, 'ul', 'ptools-proc-list');
  procList.id = 'rd-proc-list';
  el(procList, 'li', 'ptools-proc-empty', 'Toque em Atualizar para ver os 5 processos mais pesados do PC.');

  function disarmKill(pid) {
    const entry = armedKills.get(pid);
    if (!entry) return;
    clearTimer(entry.timer);
    armedKills.delete(pid);
    if (entry.btn && entry.btn.isConnected) {
      entry.btn.textContent = 'Encerrar';
      entry.btn.className = 'ptools-btn is-danger';
      entry.btn.setAttribute('aria-pressed', 'false');
    }
  }

  function disarmAllKills() {
    for (const pid of [...armedKills.keys()]) disarmKill(pid);
  }

  function renderProcesses(list) {
    disarmAllKills();
    procList.replaceChildren();
    const top5 = Array.isArray(list) ? list.slice(0, 5) : [];
    if (!top5.length) {
      el(procList, 'li', 'ptools-proc-empty', 'Nenhum processo listado pelo PC.');
      return;
    }

    for (const item of top5) {
      const pid = Number(item?.pid);
      const name = String(item?.name || `PID ${pid || '?'}`);
      const ramMb = formatNumber(item?.memory_mb ?? item?.memoryMb ?? item?.ramMb ?? 0, 1);
      const cpuPct = formatNumber(item?.cpu_pct ?? item?.cpuPct ?? item?.cpu ?? 0, 1);
      const canKill = item?.can_kill !== false && item?.canKill !== false && Number.isInteger(pid) && pid > 0;

      const li = el(procList, 'li', 'ptools-proc-item');
      const info = el(li, 'div', 'ptools-proc-info');
      el(info, 'strong', 'ptools-proc-name', name);
      el(info, 'span', 'ptools-proc-stats', `PID ${Number.isInteger(pid) ? pid : '—'} · RAM ${ramMb} MB · CPU ${cpuPct}%`);

      const killBtn = el(li, 'button', canKill ? 'ptools-btn is-danger' : 'ptools-btn', canKill ? 'Encerrar' : 'Protegido');
      killBtn.type = 'button';
      killBtn.disabled = !canKill;
      killBtn.setAttribute('aria-pressed', 'false');

      if (canKill) {
        killBtn.addEventListener('click', async () => {
          if (killBtn.disabled) return;
          if (!armedKills.has(pid)) {
            disarmAllKills();
            killBtn.textContent = 'Confirmar?';
            killBtn.className = 'ptools-btn is-armed';
            killBtn.setAttribute('aria-pressed', 'true');
            const timer = scheduleTimer(() => disarmKill(pid), CONFIRM_WINDOW_MS);
            armedKills.set(pid, { timer, btn: killBtn });
            setStatus(procStatus, `Clique novamente em "Confirmar?" em até 4 s para encerrar ${name}.`);
            return;
          }

          disarmKill(pid);
          killBtn.disabled = true;
          killBtn.textContent = 'Encerrando…';
          const res = await runOp({ op: 'kill_process', pid, confirm: true });
          if (!res?.ok) {
            killBtn.disabled = false;
            killBtn.textContent = 'Encerrar';
            const msg = res?.error || res?.message || `Não foi possível encerrar ${name}.`;
            setStatus(procStatus, msg, 'error');
            toastFn(msg, true);
            return;
          }
          const msg = res.message || `Processo ${name} encerrado.`;
          setStatus(procStatus, msg, 'ok');
          toastFn(`🛑 ${msg}`);
          li.remove();
          if (!procList.children.length) {
            el(procList, 'li', 'ptools-proc-empty', 'Lista atualizada. Toque em Atualizar para consultar novamente.');
          }
        });
      }
    }
  }

  async function refreshProcesses() {
    if (procRefreshBtn.disabled) return;
    procRefreshBtn.disabled = true;
    setStatus(procStatus, 'Consultando CPU e RAM do PC…');
    const res = await runOp({ op: 'top_processes' });
    procRefreshBtn.disabled = false;
    if (!res?.ok) {
      const msg = res?.error || res?.message || 'Não foi possível ler os processos do PC.';
      setStatus(procStatus, msg, 'error');
      toastFn(msg, true);
      return;
    }
    renderProcesses(res.processes);
    setStatus(procStatus, 'Top 5 processos atualizado.', 'ok');
  }

  procRefreshBtn.addEventListener('click', () => {
    refreshProcesses();
  });

  // ==================== Seção 4: Emergência Vídeo ====================
  const gpuCard = el(wrap, 'section', 'ptools-card');
  const gpuHead = el(gpuCard, 'div', 'ptools-card-head');
  el(gpuHead, 'h3', null, '⚡ Emergência Vídeo');
  el(
    gpuCard,
    'p',
    'ptools-desc',
    'Se a tela do PC congelar ou ficar preta, reinicie o driver gráfico do Windows com segurança (exige 2 cliques).',
  );

  const gpuRow = el(gpuCard, 'div', 'ptools-row');
  const gpuBtn = el(gpuRow, 'button', 'ptools-btn is-danger', '⚡ Reiniciar Driver de Vídeo (Win+Ctrl+Shift+B)');
  gpuBtn.type = 'button';
  gpuBtn.id = 'rd-reset-gpu-btn';
  gpuBtn.setAttribute('aria-pressed', 'false');

  const gpuStatus = el(gpuCard, 'p', 'ptools-status', '');
  gpuStatus.setAttribute('role', 'status');

  function disarmGpu() {
    clearTimer(gpuArmTimer);
    gpuArmTimer = null;
    gpuArmed = false;
    gpuBtn.textContent = '⚡ Reiniciar Driver de Vídeo (Win+Ctrl+Shift+B)';
    gpuBtn.className = 'ptools-btn is-danger';
    gpuBtn.setAttribute('aria-pressed', 'false');
  }

  gpuBtn.addEventListener('click', async () => {
    if (gpuBtn.disabled) return;
    if (!gpuArmed) {
      gpuArmed = true;
      gpuBtn.textContent = '⚠️ Confirmar reinício de vídeo? (clique de novo)';
      gpuBtn.className = 'ptools-btn is-armed';
      gpuBtn.setAttribute('aria-pressed', 'true');
      setStatus(gpuStatus, 'Clique novamente em até 4 s para disparar Win+Ctrl+Shift+B no PC.');
      gpuArmTimer = scheduleTimer(() => {
        disarmGpu();
        setStatus(gpuStatus, '');
      }, CONFIRM_WINDOW_MS);
      return;
    }

    disarmGpu();
    gpuBtn.disabled = true;
    setStatus(gpuStatus, 'Enviando Win+Ctrl+Shift+B ao driver de vídeo…');
    const res = await runOp({ op: 'reset_gpu_driver', confirm: true });
    gpuBtn.disabled = false;
    if (!res?.ok) {
      const msg = res?.error || res?.message || 'Não foi possível reiniciar o driver de vídeo.';
      setStatus(gpuStatus, msg, 'error');
      toastFn(msg, true);
      return;
    }
    const msg = res.message || 'Sinal de reinício do driver de vídeo (Win+Ctrl+Shift+B) enviado.';
    setStatus(gpuStatus, msg, 'ok');
    toastFn(`⚡ ${msg}`);
  });

  dialog.addEventListener('close', () => {
    disarmAllKills();
    disarmGpu();
  });

  document.body.append(dialog);
  renderSecondMonitor();

  function isOpen() {
    if (destroyed) return false;
    return Boolean(dialog.open || dialog.hasAttribute('open'));
  }

  function open() {
    if (destroyed) return;
    if (isOpen()) return;
    if (typeof dialog.showModal === 'function') {
      dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
  }

  function close() {
    if (destroyed) return;
    disarmAllKills();
    disarmGpu();
    if (!isOpen()) return;
    if (typeof dialog.close === 'function') {
      dialog.close();
    } else {
      dialog.removeAttribute('open');
    }
  }

  function destroy() {
    if (destroyed) return;
    close();
    clearAllTimers();
    destroyed = true;
    dialog.remove();
  }

  return {
    open,
    close,
    isOpen,
    getSecondMonitorState,
    destroy,
  };
}
