// Preferência exclusiva da tela deste aparelho. Não altera captura, SDP ou bitrate.
const key = 'kh.phone.frame.1';
const choices = [
  ['original', 'Imagem inteira', 'contain', 0, 'Mostra tudo, sem cortes. Podem aparecer faixas.'],
  ['cover', 'Preencher tela', 'cover', 0, 'Amplia sem deformar. Pode cortar as bordas do jogo.'],
  ['16:9', '16:9 · TV', 'cover', 16/9],
  ['18:9', '18:9 · Amplo', 'cover', 18/9],
  ['20:9', '20:9 · Celular', 'cover', 20/9],
  ['21:9', '21:9 · Cinema', 'cover', 21/9],
  ['4:3', '4:3 · Retrô', 'cover', 4/3],
  ['fill', 'Esticar', 'fill', 0, 'Usa todo o espaço sem cortar. Pode deformar a imagem.'],
];

export function phoneFrame(value) {
  const [id,label,fit,ratio,note] = choices.find(row=>row[0]===value) || choices[0];
  return {id,label,fit,ratio,note:note || 'Recorte central em '+id+', sem deformar. Pode deixar faixas.'};
}

export function mountPhoneFrame(dom, state, settings, changed, toast, stopDrawing, openMedia, options) {
  const {stage, stageWrap, video, wpVideo} = dom;
  let pocketLockHandler = typeof options === 'function'
    ? options
    : typeof options?.onPocketLock === 'function'
      ? options.onPocketLock
      : null;
  const mode = () => stageWrap.dataset.phoneFull;
  const hint = 'Toque no olho no canto para mostrar ou ocultar o HUD.';
  let hinted = false;
  function dismissHint() {
    if (dom.toast?.textContent === hint) dom.toast.classList.add('hidden');
  }
  let current = phoneFrame();
  try { current = phoneFrame(localStorage.getItem(key)); } catch {}
  const selects = [];
  function picker(parent, id) {
    const box = document.createElement('label');
    box.className = 'phone-framing';
    const title = document.createElement('span');
    title.textContent = 'Enquadramento';
    const input = document.createElement('select');
    input.id = id;
    for (const [value, text] of choices) input.add(new Option(text, value));
    input.addEventListener('change', () => {
      current = phoneFrame(input.value);
      try { localStorage.setItem(key, current.id); } catch {}
      apply();
      changed();
      if (id === 'phone-frame-quick' && mode()) {
        setPhoneFull('clean');
      }
    });
    box.append(title, input);
    parent.append(box);
    selects.push(input);
    return box;
  }
  picker(settings, 'phone-frame');
  const note = document.createElement('p');
  note.className = 'phone-frame-note';
  note.id = 'phone-frame-note';
  settings.append(note);
  selects[0].setAttribute('aria-describedby', note.id);
  const stats = picker(dom.videoStats, 'phone-frame-stats');
  dom.videoStats.querySelector('form').after(stats);
  const tools = document.createElement('div');
  tools.className = 'phone-view-tools';
  const hide = document.createElement('button');
  hide.id = 'phone-hide-hud';
  hide.type = 'button';
  const eye = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  eye.setAttribute('viewBox', '0 0 20 16');
  eye.setAttribute('aria-hidden', 'true');
  const shape = document.createElementNS(eye.namespaceURI, 'path');
  shape.setAttribute('fill', 'currentColor');
  shape.setAttribute('fill-rule', 'evenodd');
  shape.setAttribute('d', 'M0 6h2V4h3V2h10v2h3v2h2v4h-2v2h-3v2H5v-2H2v-2H0z M2 7v2h2v1h2v2h8v-2h2V9h2V7h-2V6h-2V4H6v2H4v1z M7 6h6v4H7z');
  const slash = document.createElementNS(eye.namespaceURI, 'path');
  slash.setAttribute('fill', '#ffbe66');
  slash.setAttribute('d', 'M16 0h3v3h-3v3h-3v3h-3v3H7v3H4v1H1v-3h3v-3h3V7h3V4h3V1h3z');
  eye.append(shape, slash);
  // Somente o ícone do olho, sem texto "Ocultar HUD".
  hide.append(eye);
  const leftTools = document.createElement('div');
  leftTools.className = 'phone-view-left';
  const cleanTools = document.createElement('div');
  cleanTools.className = 'phone-clean-tools';
  cleanTools.setAttribute('role', 'group');
  cleanTools.setAttribute('aria-label', 'Laser, desenho e mídias com HUD oculto');

  function makeCleanBtn(id, text, title, extraClass = '') {
    const b = document.createElement('button');
    b.id = id;
    b.type = 'button';
    b.className = extraClass ? `phone-clean-btn ${extraClass}` : 'phone-clean-btn';
    if (text) b.textContent = text;
    b.title = title;
    b.setAttribute('aria-label', title);
    b.setAttribute('aria-pressed', 'false');
    return b;
  }

  const cleanLaser = makeCleanBtn('phone-clean-laser', '✦', 'Apontador laser');
  const cleanDraw = makeCleanBtn('phone-clean-draw', '✎', 'Desenhar na tela');
  const cleanText = makeCleanBtn('phone-clean-text', 'Aa', 'Escrever na tela (10–15s)');
  const cleanColor = makeCleanBtn('phone-clean-color', '', 'Cor e ponta do laser', 'is-color');
  cleanColor.hidden = true;
  const cleanMedia = makeCleanBtn('phone-clean-media', '', 'Figurinhas e mídias', 'guest-media-btn');

  cleanLaser.addEventListener('click', (e) => {
    e.stopPropagation();
    dismissHint();
    dom.laserBtn?.click();
    syncCleanTools();
  });
  cleanDraw.addEventListener('click', (e) => {
    e.stopPropagation();
    dismissHint();
    dom.drawBtn?.click();
    syncCleanTools();
  });
  cleanText.addEventListener('click', (e) => {
    e.stopPropagation();
    dismissHint();
    dom.textBtn?.click();
    syncCleanTools();
  });
  cleanColor.addEventListener('click', (e) => {
    e.stopPropagation();
    dismissHint();
    dom.laserColor?.click();
  });
  cleanMedia.addEventListener('click', (e) => {
    e.stopPropagation();
    dismissHint();
    if (typeof openMedia === 'function') openMedia(cleanMedia);
    else dom.mediaBtn?.click();
    syncCleanTools();
  });
  cleanTools.append(cleanLaser, cleanDraw, cleanText, cleanColor, cleanMedia);

  function syncCleanTools() {
    const laserOn = dom.laserBtn?.getAttribute('aria-pressed') === 'true';
    const drawOn = dom.drawBtn?.getAttribute('aria-pressed') === 'true';
    const textOn = dom.textBtn?.getAttribute('aria-pressed') === 'true';
    const mediaOn = dom.mediaBtn?.getAttribute('aria-pressed') === 'true';
    cleanLaser.setAttribute('aria-pressed', String(laserOn));
    cleanLaser.classList.toggle('is-active', laserOn);
    cleanDraw.setAttribute('aria-pressed', String(drawOn));
    cleanDraw.classList.toggle('is-active', drawOn);
    cleanText.setAttribute('aria-pressed', String(textOn));
    cleanText.classList.toggle('is-active', textOn);
    cleanMedia.setAttribute('aria-pressed', String(mediaOn));
    cleanMedia.classList.toggle('is-active', mediaOn);
    cleanColor.hidden = !(laserOn || drawOn || textOn);
    const ink = dom.laserColor?.style.getPropertyValue('--laser-color');
    if (ink) cleanColor.style.setProperty('--laser-color', ink);
  }

  const toolSyncObserver = new MutationObserver(syncCleanTools);
  for (const el of [dom.laserBtn, dom.drawBtn, dom.textBtn, dom.mediaBtn, dom.laserColor]) {
    if (el) toolSyncObserver.observe(el, { attributes: true, attributeFilter: ['aria-pressed', 'style'] });
  }

  function syncEyeVisual() {
    const hidden = mode() === 'clean';
    slash.style.display = hidden ? 'none' : '';
    hide.setAttribute('aria-pressed', String(hidden));
    const label = hidden ? 'Mostrar HUD' : 'Ocultar HUD';
    hide.setAttribute('aria-label', label);
    hide.title = label;
    syncCleanTools();
  }
  function setPhoneFull(next) {
    if (next) stageWrap.dataset.phoneFull = next;
    else delete stageWrap.dataset.phoneFull;
    syncEyeVisual();
  }
  hide.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!mode()) return;
    dismissHint();
    if (mode() === 'clean') {
      setPhoneFull('tools');
      return;
    }
    setPhoneFull('clean');
  });
  const pocketBtn = makeCleanBtn('phone-pocket-lock', '🔒', 'Cinema de Bolso (Trava-Toque)', 'phone-pocket-btn');
  pocketBtn.hidden = !pocketLockHandler;
  pocketBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    dismissHint();
    if (typeof pocketLockHandler === 'function') {
      const nextLocked = pocketLockHandler();
      if (typeof nextLocked === 'boolean') {
        pocketBtn.setAttribute('aria-pressed', String(nextLocked));
        pocketBtn.classList.toggle('is-active', nextLocked);
      }
    }
  });
  leftTools.append(hide, pocketBtn, cleanTools);
  tools.append(leftTools);
  picker(tools, 'phone-frame-quick');
  stageWrap.append(tools);
  function apply() {
    for (const input of selects) input.value = current.id;
    note.textContent = current.note;
    stage.dataset.phoneFrame = current.id;
    stage.style.setProperty('--phone-video-fit', current.fit);
    if (current.ratio) stage.style.setProperty('--phone-video-ratio', String(current.ratio));
    else stage.style.removeProperty('--phone-video-ratio');
  }
  apply();
  syncEyeVisual();

  const canWatch = () => state.view === 'room' && (state.wpActive || state.hasRemoteVideo && !state.curtainActive);
  // A WebView já ocupa a tela. Expandir só o palco mantém os controles, as legendas
  // e o apontador na mesma árvore. Voltar continua a cargo do fluxo normal do APK.
  // Tocar na tela NUNCA reabre o HUD oculto — apenas o botão do olho alterna o HUD.
  function sync() {
    const expanded = stageWrap.classList.contains('is-stage-expanded');
    if (state.view !== 'room' && expanded) stageWrap.classList.remove('is-stage-expanded');
    if (!expanded || !canWatch()) {
      if (mode()) {
        setPhoneFull(null);
        dismissHint();
      }
    } else if (!mode()) {
      setPhoneFull('clean');
    } else {
      syncEyeVisual();
    }
  }
  function toggle() {
    if (!canWatch() && !mode()) return false;
    stageWrap.classList.toggle('is-stage-expanded');
    sync();
    if (mode() === 'clean' && !hinted) {
      hinted = true;
      toast(hint);
    }
    return true;
  }
  function setPocketLockHandler(fn) {
    pocketLockHandler = typeof fn === 'function' ? fn : null;
    pocketBtn.hidden = !pocketLockHandler;
  }
  function setPocketLocked(locked) {
    const on = Boolean(locked);
    pocketBtn.setAttribute('aria-pressed', String(on));
    pocketBtn.classList.toggle('is-active', on);
  }
  return {
    sync,
    toggle,
    fit: () => current.fit,
    setClean: () => { if (mode()) setPhoneFull('clean'); },
    setPocketLockHandler,
    setPocketLocked,
    pocketLockBtn: pocketBtn,
  };
}
