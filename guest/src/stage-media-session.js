import { createStageMediaStage } from './stage-media-stage.js?v=195';
import { bindStageMediaInput } from './stage-media-input.js?v=195';
import { prepareStageMedia, warmStagePrint } from './stage-media-codec.js?v=195';
import { saveStageMedia } from './stage-media-library.js?v=195';
import { createDigitalBoardPane, getBoardSpec, rememberBoardSpec } from './stage-digital-board.js?v=195';
import { normalizeStageFrame } from './stage-media-frames.js?v=195';

// Uma sessão por malha. A autoridade, o cache e o transporte vivem no
// controlador; nenhuma URL do navegador é usada como identidade no protocolo.
export function mountStageMedia({
  mesh, root, surfaces, surface, notice, blocked, createTray,
  beforePick, onToggle, onAiming, onPolicy, onBusy, pasteMedia, guest = false,
}) {
  const control = mesh.stageMedia;
  const getSurface = () => document.hidden || !control.policy.enabled ? null : surface();
  let lastTarget, lastRoom, preparing, tray, editDialog, dragging = false, destroyed = false;
  const busy = () => Boolean(tray?.isOpen() || editDialog?.open || stage.isAiming() || preparing || dragging);
  function closeEditDialog() {
    if (!editDialog) return;
    const dlg = editDialog;
    editDialog = null;
    try { if (dlg.open) dlg.close(); } catch {}
    dlg.remove();
    busyChanged();
  }
  function openBoardEditDialog(item) {
    const spec = getBoardSpec(item.id) || (item.sha256 && getBoardSpec(item.sha256));
    if (!spec) return;
    closeEditDialog();
    const dlg = document.createElement('dialog');
    dlg.className = 'sdb-edit-dialog';
    dlg.setAttribute('aria-label', 'Editar Painel Digital');
    const pane = createDigitalBoardPane({
      initialSpec: spec,
      onCancelEdit: closeEditDialog,
      onPlace: async ({ blob, spec: nextSpec, widget: nextWidget = null }) => {
        closeEditDialog();
        const ok = await send({
          blob,
          boardSpec: nextSpec,
          widget: nextWidget,
          frame: item.frame ?? 'none',
          physics: item.physics ?? null,
        }, {
          xNorm: item.xNorm,
          yNorm: item.yNorm,
          wNorm: item.wNorm,
          rot: item.rot ?? 0,
          flipX: Boolean(item.flipX),
          frame: item.frame ?? 'none',
          physics: item.physics ?? null,
          widget: nextWidget,
          ttlMs: item.pinned ? 0 : (item.ttlMs || 10000),
        });
        if (ok) control.remove(item.id);
      },
      onNotice: notice,
    });
    if (!pane) return;
    dlg.append(pane);
    dlg.addEventListener('close', () => {
      if (editDialog === dlg) {
        editDialog = null;
        dlg.remove();
        busyChanged();
      }
    });
    document.body.append(dlg);
    editDialog = dlg;
    dlg.showModal();
    busyChanged();
  }
  function busyChanged() {
    if (!onBusy) return;
    if (busy()) onBusy(true);
    // Trocar a gaveta pela mira não pode reativar o controle por um instante.
    else queueMicrotask(() => { if (!destroyed && !busy()) onBusy(false); });
  }
  const stage = createStageMediaStage({
    control, getSurface, onNotice:notice,
    onEditBoard: openBoardEditDialog,
    onSave:async (item,blob) => {
      try {
        if (tray) await tray.save(item,blob);
        else {
          await saveStageMedia(item,blob);
          notice('Salvo na biblioteca deste navegador.');
        }
      } catch (error) { notice(error.message || 'Não foi possível salvar a mídia.'); }
    },
    onPlace:send, guest,
    onAiming:active=>{ onAiming?.(active); busyChanged(); },
    onDragging:active=>{ dragging = active; busyChanged(); },
  });
  function canSend(silent=false) {
    if (control.policy.enabled && mesh.roomCode && !blocked?.()) return true;
    if (!silent && !control.policy.enabled) notice('O anfitrião pausou as mídias da sala.');
    return false;
  }
  function cancelPreparation() {
    if (!preparing) return;
    preparing.abort();
    preparing = null;
    busyChanged();
  }
  async function pick(source) {
    if (!getSurface() || !canSend()) return;
    cancelPreparation();
    const job = preparing = new AbortController();
    busyChanged();
    const room = mesh.roomCode;
    const baseSettings = tray?.settings?.() ?? {ttlMs:10000,wNorm:.22,frame:'none'};
    tray.close();
    beforePick?.();
    try {
      const prepared = source.blob
        ? await prepareStageMedia(source.blob,{maxBytes:control.policy.maxBytes,signal:job.signal})
        : source;
      if (!job.signal.aborted && room === mesh.roomCode && getSurface() && canSend()) {
        const frame = normalizeStageFrame(source.frame ?? baseSettings.frame);
        const nextSource = {
          ...prepared,
          ...(source.boardSpec ? { boardSpec: source.boardSpec } : {}),
          ...(frame !== 'none' ? { frame } : {}),
          ...(source.physics ? { physics: source.physics } : {}),
          ...(source.widget ? { widget: source.widget } : {}),
        };
        stage.aim(nextSource, {
          ...baseSettings,
          ...(source.ttlMs !== undefined ? { ttlMs: source.ttlMs } : {}),
          rot: source.rot ?? 0,
          flipX: Boolean(source.flipX),
          frame,
        });
      }
    } catch (error) {
      if (!job.signal.aborted) notice(error.message || 'Não foi possível abrir esta mídia.');
    } finally {
      if (preparing === job) { preparing = null; busyChanged(); }
    }
  }
  async function send(source,point) {
    const current = getSurface();
    if (!source || !current || !canSend()) return false;
    const {ttlMs,wNorm} = tray?.settings() ?? {ttlMs:10000,wNorm:.22};
    const c = current.crop;
    const {xNorm = c ? c.x + c.w/2 : .5, yNorm = c ? c.y + c.h/2 : .5} = point ?? {};
    cancelPreparation();
    tray?.close();
    stage.cancel();
    try {
      const frame = normalizeStageFrame(point?.frame ?? source.frame);
      const physics = point?.physics !== undefined ? point.physics : (source.physics ?? null);
      const widget = point?.widget !== undefined ? point.widget : (source.widget ?? null);
      const id = source.boardSpec ? `board_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}` : undefined;
      if (source.boardSpec && id) rememberBoardSpec(id, source.boardSpec);
      const ok = await control.place({
        ...(id ? { id } : {}),
        ...(source.blob ? {blob:source.blob} : {sourceKind:'pack',packId:source.packId}),
        targetPeerId:current.targetPeerId, xNorm,yNorm,
        rot:point?.rot ?? source.rot ?? 0,
        flipX:Boolean(point?.flipX ?? source.flipX),
        ...(frame !== 'none' ? { frame } : {}),
        ...(physics ? { physics } : {}),
        ...(widget ? { widget } : {}),
        ttlMs:point?.ttlMs ?? source.ttlMs ?? ttlMs, wNorm:point?.wNorm ?? wNorm,
      });
      if (ok && source.boardSpec && id) {
        const placed = control.items.get(id);
        if (placed?.sha256) rememberBoardSpec(placed.sha256, source.boardSpec);
      }
      if (!ok && mesh.isVisitingForeignRoom !== false && getSurface() &&
          !mesh.peers.get(mesh.roomOwnerPeerId)?.capabilities?.stageMedia) {
        notice('O anfitrião ainda não oferece suporte a mídias.');
      }
      return ok;
    } catch (error) {
      notice(error.message || 'Não foi possível enviar a mídia.');
      return false;
    }
  }
  const input = bindStageMediaInput({
    root,surfaces,getSurface,canSend,blocked,send,notice,onPastePick:pick,pasteMedia,
    dragged:createTray ? ()=>tray.dragged() : null,
  });
  tray = createTray?.({
    parent:root, guest, onPick:pick, onNotice:notice,
    onPaste:event=>{ if (!pasteMedia || event?.isTrusted) input.paste(); },
    onToggle:open=>{
      if (!open) input.invalidatePaste();
      onToggle?.(open);
      busyChanged();
    },
  });
  function dismiss() {
    const wasBusy = busy();
    closeEditDialog();
    input.reset();
    cancelPreparation();
    stage.cancel();
    tray?.close();
    return wasBusy;
  }
  function sync() {
    // O seletor nativo de arquivos esconde temporariamente a WebView.
    if (document.hidden && tray?.isChoosing() && mesh.roomCode === lastRoom && control.policy.enabled) {
      const selected = surface();
      if (selected && (selected.targetPeerId ?? 'watch-party') === lastTarget) {
        stage.sync();
        return;
      }
    }
    const current = getSurface();
    const key = current ? (current.targetPeerId ?? 'watch-party') : undefined;
    if (lastRoom !== mesh.roomCode || lastTarget !== key) {
      dismiss();
      lastTarget = key;
      lastRoom = mesh.roomCode;
    }
    stage.sync();
  }
  function policy() {
    tray?.setPolicy(control.policy);
    onPolicy?.(control);
    sync();
  }
  function handle(event) {
    if (event.type === 'media-rejected') return notice(event.message);
    if (event.type === 'media-progress') {
      const verb = event.direction === 'tx' ? 'Enviando mídia' : 'Recebendo mídia';
      return notice(event.pct >= 100 ? 'Mídia enviada para a sala.' : `${verb}… ${event.pct}%`);
    }
    if (event.type === 'media-policy') policy();
    if (event.type === 'media-clear') dismiss();
    stage.handle(event);
  }
  const visibility = () => { if (document.hidden && !tray?.isChoosing()) dismiss(); sync(); };
  document.addEventListener('visibilitychange',visibility);
  policy();
  return {
    handle,sync,dismiss,
    busy, mediaElement:stage.mediaElement,
    toggle(anchor) {
      if (!tray || !getSurface() || !canSend()) return;
      cancelPreparation();
      stage.cancel();
      if (!tray.isOpen()) warmStagePrint();
      tray.toggle(anchor);
    },
    destroy() {
      destroyed = true;
      document.removeEventListener('visibilitychange',visibility);
      dismiss();
      input.destroy();
      stage.destroy();
      tray?.destroy();
    },
  };
}
