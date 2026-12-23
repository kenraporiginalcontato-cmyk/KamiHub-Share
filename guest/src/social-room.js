import { createAvatarElement } from './profile-avatar.js?v=195';
import { finishBox } from './kami-wallet.js?v=195';
import { cameraDedicated } from './cam-wire.js?v=195';
import { sendSocial } from './social-wire.js?v=195';
import { mountCinemaFx } from './cinema-fx.js?v=195';
import { mountBingo } from './session-bingo.js?v=195';
import { mountStudio } from './studio-room.js?v=195';
import { mountKamiBoxController } from './kamibox-controller.js?v=195';
import { mountKamiVoice } from './kami-voice.js?v=195';
import { mountParty } from './party-room.js?v=195';
import { getStudioStamp } from './gacha-cosmetics.js?v=195';
import { mountRouteRadar } from './route-radar.js?v=195';
import { mountPetSocial } from './pet-social.js?v=195';
import { mountPetRace } from './pet-race.js?v=195';
import { mountTierList } from './tier-list.js?v=195';
import { mountKamiCam } from './kami-cam.js?v=195';
import { mountMiniArcade } from './mini-arcade.js?v=195';

const modules = { cinema: mountCinemaFx, bingo: mountBingo };

function participants(client) {
  const result = [];
  const add = (peer, id, name, speaking) => {
    const clean = String(name || '').replace(/[\u0000-\u001f\u007f-\u009f<>\u202a-\u202e\u2066-\u2069]/gu, '').trim();
    result.push({ id, name: Array.from(clean).slice(0, 24).join('') || 'Convidado',
      avatarId: peer.avatarId, speaking: !!speaking });
  };
  add(client, client.localPeerId, client.displayName,
    !client.micMuted && (client.localSpeaking || client._localSpeaking));
  for (const peer of client.peers.values()) {
    if (peer.closed || peer.interrupted || peer.controlDc?.readyState !== 'open') continue;
    add(peer, peer.id, peer.name, peer.speaking || peer.voiceActive);
  }
  return result;
}

// Uma montagem por sala. A identidade do par sempre vem do canal, nunca do texto recebido.
export function mountSocialRoom(config) {
  const client = config.getClient();
  const room = client?.roomCode;
  if (!room) return null;
  const abort = new AbortController();
  const { signal } = abort;
  const live = () => !signal.aborted && config.getClient() === client && client.roomCode === room;
  const toggle = document.getElementById('social-toggle');
  const side = document.getElementById('social-side');
  const toolbar = document.createElement('div');
  toolbar.id = 'social-toolbar';
  toolbar.hidden = true;
  toolbar.setAttribute('role', 'group');
  toolbar.setAttribute('aria-label', 'Cinema e atividades da sala');
  const heading = document.createElement('div');
  heading.className = 'social-heading';
  heading.textContent = 'Cinema e atividades';
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'social-close';
  close.setAttribute('aria-label', 'Fechar atividades');
  close.textContent = '×';
  heading.append(close);
  toolbar.append(heading);
  const rail = config.desktop ? document.getElementById('activity-rail') : null;
  if (rail) rail.append(toolbar);
  else toggle.after(toolbar);
  toggle.hidden = false;
  const instances = new Map();

  function closeToolbar() {
    toolbar.hidden = true;
    toggle.setAttribute('aria-expanded', 'false');
  }
  function place() {
    if (toolbar.hidden) return;
    if (rail) {
      const target = document.body.classList.contains('is-stage-fullscreen') ? side : rail;
      if (toolbar.parentElement !== target) target.append(toolbar);
      return;
    }
    const anchor = toggle.parentElement.getBoundingClientRect();
    const bounds = config.stage.parentElement.getBoundingClientRect();
    const width = Math.min(348, bounds.width - 20, innerWidth - 28);
    toolbar.style.width = width + 'px';
    const left = Math.max(10 + bounds.left, Math.min(anchor.right, bounds.right - 10) - width);
    toolbar.style.left = Math.round(left - anchor.left) + 'px';
    toolbar.style.setProperty('--social-height', Math.max(84, anchor.top - bounds.top - 14) + 'px');
  }
  toggle.addEventListener('click', () => {
    if (!toolbar.hidden) return closeToolbar();
    toolbar.hidden = false;
    toggle.setAttribute('aria-expanded', 'true');
    place();
    refresh();
  }, { signal });
  close.addEventListener('click', () => { closeToolbar(); toggle.focus(); }, { signal });
  document.addEventListener('pointerdown', e => {
    if (!toolbar.hidden && !toggle.parentElement.contains(e.target) && !toolbar.contains(e.target)) closeToolbar();
  }, { signal, capture: true });
  document.addEventListener('keydown', e => {
    if (!toolbar.hidden && e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeToolbar();
      toggle.focus();
    }
  }, { signal, capture: true });
  if (rail) {
    const layout = new MutationObserver(place);
    layout.observe(document.body, {attributeFilter:['class']});
    signal.addEventListener('abort', () => layout.disconnect(), {once:true});
  }
  window.addEventListener('resize', place, { signal });
  document.addEventListener('fullscreenchange', place, { signal });

  let pending = false;
  function refresh() {
    if (!live() || pending) return;
    pending = true;
    queueMicrotask(() => {
      pending = false;
      if (!live()) return;
      for (const view of instances.values()) view.refresh?.();
      studio.refresh();
      party.refresh();
    });
  }

  const ctx = {
    ...config, toolbar, side, closeToolbar, signal, getStudioStamp, createAvatarElement,
    getParticipants: () => live() ? participants(client) : [],
    getTheme: () => document.documentElement.dataset.tema === 'terror' ? 'terror' : 'natal',
    award: key => {
      if (live()) window.dispatchEvent(new CustomEvent('kami-award', { detail: key }));
    },
    notify: text => { if (live()) config.notify(text); },
    announce: text => { if (live()) config.announce(text); },
  };
  for (const [topic, mount] of Object.entries(modules)) {
    instances.set(topic, mount({
      ...ctx,
      send: (payload, peerId) => live() && sendSocial(client, topic, payload, peerId),
    }));
  }
  const voice=mountKamiVoice(ctx);
  instances.set('kami-voice',voice);
  const boxCtx={...ctx,voice,busy:ctx.controlsBusy ?? ctx.busy,
    finishBox:(finish,id)=>live()&&finishBox(finish,id),
    saveBoxTrophy:(finish,scene)=>live()&&studio.saveBoxTrophy(finish,scene),
    send:(payload,id)=>live()&&sendSocial(client,'kamibox',payload,id)};
  const box=config.mountBox ? config.mountBox(boxCtx,mountKamiBoxController) : mountKamiBoxController(boxCtx);
  instances.set('kamibox',box);
  let playing = false;
  let petSocial = null;
  let lastStagePetInteractAt = -Infinity;
  const studio=mountStudio({...ctx,busy:()=>playing||ctx.busy(),
    getRoomPets:()=>petSocial?.getRoomPets?.()||[],
    onRoomPetInteract:(peerId,actionId)=>{
      if(!live()||typeof peerId!=='string'||typeof actionId!=='string')return false;
      if(typeof petSocial?.interact==='function')return petSocial.interact(peerId,actionId);
      const now=performance.now();
      if(now-lastStagePetInteractAt<750)return false;
      lastStagePetInteractAt=now;
      return sendSocial(client,'pet-social',{op:'interact',target:peerId,action:actionId});
    },
    sendTo:(topic,payload,id)=>live()&&sendSocial(client,topic,payload,id)});
  const getLocalPetLook = () => studio.getLocalPetLook();
  petSocial = mountPetSocial({
    ...ctx,
    getLocalPetLook,
    send: (payload, id) => live() && sendSocial(client, 'pet-social', payload, id),
  });
  instances.set('pet-social', petSocial);
  window.addEventListener('kami-room-pets-change', () => {
    if (live()) studio.syncLive?.();
  }, { signal });
  studio.syncLive?.();
  const petRace = mountPetRace({
    ...ctx,
    getLocalPetLook,
    getRoomPets: () => petSocial.getRoomPets(),
    send: (payload, id) => live() && sendSocial(client, 'petrace', payload, id),
  });
  instances.set('petrace', petRace);
  const tierList = mountTierList({
    ...ctx,
    send: (payload, id) => live() && sendSocial(client, 'tierlist', payload, id),
  });
  instances.set('tierlist', tierList);
  const quickCamera = document.getElementById('cam-quick-open');
  const kamiCam = mountKamiCam({
    ...ctx,
    camStageBusy: () => config.stage.classList.contains('live-open') || config.camStageBusy?.(),
    camDedicated: ids => cameraDedicated(client, ids, ctx.videoActive?.() || ctx.isEco?.()),
    send: (payload, id) => live() && sendSocial(client, 'kamicam', payload, id),
  });
  instances.set('kamicam', kamiCam);
  if (quickCamera) {
    quickCamera.hidden = false;
    quickCamera.dataset.live = 'false';
    quickCamera.addEventListener('click', () => {
      if (!live()) return;
      config.closeDrawer?.();
      kamiCam.open();
    }, { signal });
  }
  // O palco interativo e o controle touch alteram a classe sem mudar o vídeo.
  let stageFlags = '';
  const watchStage = new MutationObserver(() => {
    const next = ['live-open', 'pad-playing'].map(name => config.stage.classList.contains(name)).join();
    if (live() && stageFlags !== next) {
      stageFlags = next;
      kamiCam.refresh();
    }
  });
  watchStage.observe(config.stage, { attributeFilter: ['class'] });
  const miniArcade = mountMiniArcade({
    ...ctx,
    send: (payload, id) => live() && sendSocial(client, 'miniarcade', payload, id),
  });
  instances.set('miniarcade', miniArcade);
  window.addEventListener('kami-mini-arcade-open', e => {
    if (live()) miniArcade.open(e.detail?.game);
  }, { signal });
  const routeRadar = mountRouteRadar(ctx);
  instances.set('route-radar', routeRadar);
  const party=mountParty({...ctx,send:(payload,id)=>live()&&sendSocial(client,'party',payload,id),
    partyMode(mode) {
      playing=!!mode;
      ctx.partyMode?.(mode);
      if(live())studio.refresh();
    }
  });
  const bingo = document.getElementById('kb-panel');
  const column = rail?.closest('.col-right');
  const wrap = side.closest('.guest-stage-wrap');
  const syncPanels = () => {
    const active = !toolbar.hidden && toolbar.parentElement === rail;
    const open = Array.from(side.children).some(el => !el.hidden);
    const set = (el,key,value) => {
      if (el && el.dataset[key] !== String(value)) el.dataset[key] = String(value);
    };
    set(rail,'active',active);
    set(column,'activityOpen',active);
    set(side,'active',open);
    set(wrap,'sideOpen',open);
    set(document.body,'bingoOpen',!!bingo && !bingo.hidden);
    set(document.body,'socialOpen',!!rail && open);
  };
  const panels = new MutationObserver(syncPanels);
  panels.observe(side,{childList:true});
  for (const el of new Set([toolbar, ...side.children])) panels.observe(el,{attributeFilter:['hidden']});
  syncPanels();
  const observer = new MutationObserver(refresh);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-tema'] });
  document.addEventListener('visibilitychange', refresh, { signal });
  refresh();
  return {
    refresh,
    studio,
    party,
    voice,
    box,
    petSocial,
    petRace,
    tierList,
    kamiCam,
    miniArcade,
    routeRadar,
    get expanded() {
      return !toolbar.hidden ||
        !!document.querySelector('#studio-dialog[open],#pet-social-dialog[open],#pet-race-dialog[open],#tier-list-dialog[open],#kami-cam-dialog[open],#mini-arcade-dialog[open],#route-radar-dialog[open]');
    },
    receive(peer, topic, payload) {
      if (!live() || !peer || client.peers.get(peer.id) !== peer || peer.closed) return;
      if (instances.has(topic)) {
        const res = instances.get(topic).receive?.(peer, payload);
        if (topic === 'pet-social' && res) {
          if (payload?.op === 'sync') studio.syncLive?.();
          else if (payload?.op === 'interact') studio.reactRemotePet?.(peer.id, payload.target, payload.action);
        }
        return res;
      }
      if(topic==='party')return party.receive(peer,payload);
      return studio.receive(peer,topic,payload);
    },
    sync(id) {
      if (!live() || !client.peers.has(id)) return;
      refresh();
      for (const view of instances.values()) view.sync?.(id);
      studio.sync(id);
      studio.syncLive?.();
      party.sync(id);
    },
    destroy() {
      if (signal.aborted) return;
      abort.abort();
      observer.disconnect();
      watchStage.disconnect();
      if (quickCamera) {
        quickCamera.hidden = true;
        delete quickCamera.dataset.live;
      }
      box.destroy();
      instances.delete('kamibox');
      party.destroy();
      studio.destroy();
      closeToolbar();
      toggle.hidden = true;
      for (const view of instances.values()) view.destroy?.();
      instances.clear();
      toolbar.remove();
      panels.disconnect();
      side.replaceChildren();
      if (bingo) bingo.hidden = true;
      syncPanels();
    },
  };
}
