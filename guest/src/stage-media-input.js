// Entrada de mídia no palco. Apenas bytes, nunca URLs, HTML ou caminhos.
import { warmStagePrint } from './stage-media-codec.js?v=160';
import { mapClientPointToStageMediaNorm } from './stage-media-overlay.js?v=160';

const INTERNAL = 'application/x-kamihub-stage-media';
const accepts = type => /^(image|video)\//i.test(type);
const typeOf = (dt,type) => Array.from(dt?.types ?? []).includes(type);

export function clipboardMedia(dt) {
  for (const item of dt?.items || []) {
    if (item.kind !== 'file' || !accepts(item.type)) continue;
    const file = item.getAsFile();
    if (file) return file;
  }
  return Array.from(dt?.files || []).find(file=>accepts(file.type));
}

export function bindStageMediaInput({
  root, surfaces, getSurface, canSend, send, notice, dragged, onPastePick, blocked, pasteMedia,
}) {
  const life = new AbortController();
  const listen = (el,name,fn,options) => el.addEventListener(name,fn,{...options,signal:life.signal});
  let prompt, timeout, lastMouse, marker, revision = 0;
  const dismiss = () => {
    clearTimeout(timeout);
    prompt?.remove();
    prompt = null;
  };
  const unmark = () => { marker?.remove(); marker = null; };
  const reset = () => { revision++; dismiss(); unmark(); lastMouse = null; };
  function point(surface,mouse) {
    if (!mouse) return null;
    const {video,fit,crop} = surface;
    return mapClientPointToStageMediaNorm(video,mouse.clientX,mouse.clientY,fit,crop);
  }
  function unavailable(el) {
    return blocked?.() || el?.closest?.('dialog,[role="dialog"],[aria-modal=true],input[type=password],input[autocomplete=one-time-code],[data-sensitive],input[id*="pin" i],input[id*="token" i],input[id*="secret" i]') ||
      document.querySelector('dialog[open], .modal-backdrop:not(.hidden):not([hidden])');
  }

  function offer(blob) {
    dismiss();
    prompt = document.createElement('section');
    prompt.className = 'sm-clipboard';
    prompt.setAttribute('role','status');
    const label = document.createElement('span');
    label.textContent = blob.type.startsWith('video/') ? 'Vídeo copiado' : 'Imagem copiada';
    prompt.append(label);
    for (const [name,action] of [['Mostrar na tela',true],['Cancelar',false]]) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = name;
      btn.addEventListener('click',() => {
        dismiss();
        if (action && getSurface() && !unavailable() && canSend()) send({blob});
      });
      prompt.append(btn);
    }
    root.append(prompt);
    timeout = setTimeout(dismiss,12000);
  }

  // Não capturar nem suprimir teclas. Durante controle remoto ou em
  // formulários protegidos, não carregue o processador de imagens.
  listen(document,'keydown',e=>{
    if (e.key==='Control' && !e.repeat && !e.defaultPrevented && !e.shiftKey &&
        !e.altKey && getSurface() && !unavailable(e.target)) warmStagePrint();
  },{passive:true});
  listen(document,'paste',e=>{
    const surface = getSurface();
    if (e.defaultPrevented || !surface || unavailable(e.target) || unavailable(document.activeElement)) return;
    const blob = clipboardMedia(e.clipboardData);
    if (!blob || !canSend()) return;
    if ([e.target,document.activeElement].some(el=>el?.isContentEditable ||
        el?.closest?.('input,textarea,select,[role="textbox"]'))) {
      // Colar texto continua sendo responsabilidade do próprio campo.
      if (!typeOf(e.clipboardData,'text/plain')) e.preventDefault();
      offer(blob);
      return;
    }
    e.preventDefault();
    dismiss();
    send({blob},point(surface,lastMouse));
  });
  async function paste() {
    const token = ++revision;
    if (!getSurface() || !canSend() || unavailable()) return;
    const current = () => token === revision && getSurface() && !unavailable() && canSend();
    if (pasteMedia) {
      try {
        const blob = await pasteMedia();
        if (current()) onPastePick({blob});
      } catch (error) {
        if (current()) notice(error?.message || 'Não foi possível colar esta mídia.');
      }
      return;
    }
    try {
      for (const item of await navigator.clipboard.read()) {
        const type = item.types.find(t=>t==='image/gif') || item.types.find(accepts);
        if (!type) continue;
        const blob = await item.getType(type);
        if (current()) onPastePick({blob});
        return;
      }
      notice('Copie uma imagem, GIF ou vídeo antes de colar.');
    } catch {
      if (current()) notice(navigator.maxTouchPoints ? 'Não foi possível colar. Escolha a mídia nos arquivos.' :
        'Use Ctrl+V sobre a transmissão para colar a mídia.');
    }
  }

  if (dragged) {
    const highlight = (surface,p) => {
      const {parent,video} = surface;
      if (!marker) {
        marker = document.createElement('div');
        marker.className = 'sm-drop-target';
        const hint = document.createElement('span');
        hint.textContent = 'Solte para mostrar na transmissão!';
        marker.append(hint);
        parent.append(marker);
      }
      const box = video.getBoundingClientRect(), rect = parent.getBoundingClientRect();
      for (const [key,num] of Object.entries({left:box.left-rect.left,top:box.top-rect.top,
        width:box.width,height:box.height,'--sm-x':p.clientX-box.left,'--sm-y':p.clientY-box.top})) {
        const value = Math.round(num)+'px';
        if (marker.style.getPropertyValue(key)!==value) marker.style.setProperty(key,value);
      }
    };
    for (const node of surfaces) {
      listen(node,'dragleave',e=>{ if (!node.contains(e.relatedTarget)) unmark(); });
      for (const event of ['dragover','drop']) listen(node,event,e=>{
        const dt = e.dataTransfer, drop = event==='drop';
        if (drop) unmark();
        if (!dt || (!typeOf(dt,'Files') && !typeOf(dt,INTERNAL) && !dt.files?.length)) return;
        // Evita que o navegador navegue até um arquivo rejeitado.
        e.preventDefault();
        const surface = getSurface();
        if (!surface || surface.parent!==node || unavailable(e.target) || !canSend(!drop)) {
          dt.dropEffect='none';
          return unmark();
        }
        const pos = point(surface,e);
        if (!pos) {
          dt.dropEffect='none';
          if (drop) notice('Solte dentro da imagem do vídeo.');
          return unmark();
        }
        dt.dropEffect='copy';
        if (!drop) return highlight(surface,e);
        const source = typeOf(dt,INTERNAL) ? dragged() : dt.files[0] && {blob:dt.files[0]};
        if (source) send(source,pos);
      });
    }
    listen(document,'dragend',unmark);
    listen(document,'drop',unmark);
  }
  for (const node of surfaces) {
    listen(node,'pointermove',e=>{
      if (e.pointerType!=='touch') lastMouse = {clientX:e.clientX,clientY:e.clientY};
    },{passive:true});
    listen(node,'pointerleave',()=>{ lastMouse = null; });
  }
  listen(window,'blur',()=>{lastMouse = null; unmark();});
  return {paste,reset,invalidatePaste(){ revision++; },destroy(){ reset(); life.abort(); }};
}
