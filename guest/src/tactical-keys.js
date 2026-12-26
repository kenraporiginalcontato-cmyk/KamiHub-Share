// Os dois atalhos compartilham a seleção dos botões e um único gesto.
// Só acompanhamos o mouse sem clique para a ferramenta ativada por atalho.
export const defaultKeys = Object.freeze({laser:'Shift+F8',draw:'Shift+F9'});

export function keyTool(e, keys = defaultKeys) {
  if (e.altKey || e.metaKey || e.isComposing || e.getModifierState?.('AltGraph')) return null;
  const key = (e.ctrlKey ? 'Ctrl+' : '') + (e.shiftKey ? 'Shift+' : '') + e.code;
  return key === keys.laser ? 'laser' : key === keys.draw ? 'draw' : null;
}

export function bindTacticalKeys({overlay, canvas, available, select, bindings, blocked}) {
  let selected = null;
  let tracing = false;
  function finish() {
    if (!tracing) return;
    tracing = false;
    if (selected === 'laser') overlay.endLocalLaser();
    else overlay.endLocalStroke();
  }
  function cancel() {
    finish();
    selected = null;
  }
  function reset() {
    if (!selected) return;
    cancel();
    select('none');
  }
  function follow(event) {
    if (!selected) return;
    if (event.target !== canvas || event.pointerType !== 'mouse' || event.buttons) return finish();
    if (!available() || overlay.getDebugStats().tool !== selected) return reset();
    const {clientX:x,clientY:y} = event;
    if (!tracing) {
      tracing = (selected === 'laser' ? overlay.triggerLocalLaser(x,y,true) : overlay.startLocalStroke(x,y)).ok;
    } else if (selected === 'laser') overlay.extendLocalLaser(x,y);
    else overlay.extendLocalStroke(x,y);
  }
  window.addEventListener('keydown', e => {
    if (e.code === 'Escape' && selected) {
      reset();
      e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }
    const tool = keyTool(e, bindings?.());
    if (!tool || blocked?.(e.code) || e.defaultPrevented || document.hidden || document.pointerLockElement ||
        e.target?.isContentEditable || e.target?.closest?.('input,textarea,select,[role="textbox"]') ||
        document.querySelector('dialog[open]') || !available()) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.repeat) return;
    const next = overlay.getDebugStats().tool === tool ? 'none' : tool;
    cancel();
    select(next);
    if (next !== 'none' && overlay.getDebugStats().tool === next) selected = next;
  }, true);
  canvas.addEventListener('pointermove', follow);
  canvas.addEventListener('pointerleave', finish);
  canvas.addEventListener('pointerdown', finish, true);
  window.addEventListener('blur', reset);
  window.addEventListener('pagehide', reset);
  document.addEventListener('visibilitychange', reset);
  return {cancel,reset};
}
