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

export function mountPhoneFrame(dom, state, settings, changed, toast, stopDrawing) {
  const {stage, stageWrap, video, wpVideo} = dom;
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
      if (id === 'phone-frame-quick' && mode() && !state.laserActive) {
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
  function syncEyeVisual() {
    const hidden = mode() === 'clean';
    slash.style.display = hidden ? 'none' : '';
    hide.setAttribute('aria-pressed', String(hidden));
    const label = hidden ? 'Mostrar HUD' : 'Ocultar HUD';
    hide.setAttribute('aria-label', label);
    hide.title = label;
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
    if (state.laserActive) stopDrawing();
    setPhoneFull('clean');
  });
  tools.append(hide);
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
    } else if (!mode() || (state.laserActive && mode() === 'clean')) {
      setPhoneFull(state.laserActive ? 'tools' : 'clean');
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
  return { sync, toggle, fit: () => current.fit, setClean: () => { if (mode()) setPhoneFull('clean'); } };
}
