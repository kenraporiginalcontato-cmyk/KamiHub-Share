import {attachRoomMotion} from './room-motion.js?v=195';
import { recoverAndroidRoom } from './android-recovery.js?v=195';
import { mountPhoneFrame } from './android-frame.js?v=195';
import { createNetworkProfileController } from './network-profile.js?v=195';

const PREFS = 'kh.phone.preferences.1';
const HISTORY = 'kh.phone.rooms.1';
const profiles = {auto:'Automático',game:'60 FPS Jogo',cinema:'Cinema',battery:'Economia de Bateria'};
const locks = {auto:'Automática',portrait:'Vertical',landscape:'Horizontal'};
const valid = value => typeof value === 'string' && /^[A-Z0-9]{6}$/.test(value);
function read(key) { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } }
function store(key, data) { try { localStorage.setItem(key,JSON.stringify(data)); } catch { /* armazenamento indisponível */ } }

export function phonePrefs(value) {
  const pick = (list,key) => typeof key === 'string' && Object.hasOwn(list,key) ? key : 'auto';
  return {profile:pick(profiles,value?.profile),lock:pick(locks,value?.lock),
    tactile:value?.tactile !== false, pip:value?.pip !== false};
}
export function roomHistory(value, code, action = 'visit') {
  const rooms = [];
  for (const entry of Array.isArray(value) ? value.slice(0,8) : []) {
    if (valid(entry?.code) && !rooms.some(r=>r.code===entry.code)) {
      rooms.push({code:entry.code,star:entry.star===true});
    }
  }
  if (valid(code)) {
    const i = rooms.findIndex(r=>r.code===code);
    const old = i < 0 ? null : rooms.splice(i,1)[0];
    if (action === 'visit') rooms.unshift(old || {code,star:false});
    else if (action === 'star' && old) rooms.splice(i,0,{code,star:!old.star});
  }
  return rooms.sort((a,b)=>Number(b.star)-Number(a.star)).slice(0,8);
}
export function backDecision(room, layer, previous, now) {
  if (layer) return 'close';
  if (!room) return 'exit';
  return previous != null && now >= previous && now-previous <= 2000 ? 'leave' : 'confirm';
}
export function turnKey(s) {
  if (s?.role!=='player') return '';
  const play = s.phase==='prompt' && s.prompt && s.prompt.kind!=='wait' && s.answer==null;
  const vote = s.phase==='vote' && s.id!==s.speaker && s.vote==null && s.options?.length;
  return play || vote ? JSON.stringify([s.session,s.id,s.round,s.phase,s.prompt?.kind,s.speaker]) : '';
}
export function cleanVideo(active,video,blocked) {
  return !!(active && !blocked && video && !video.paused && !video.ended && video.readyState>=2);
}

function node(parent,tag,text,id) {
  const el = document.createElement(tag);
  if (id) el.id = id;
  if (text) el.textContent = text;
  parent.append(el);
  return el;
}
function button(parent,text,fn,id) {
  const b = node(parent,'button',text,id);
  b.type='button';
  b.addEventListener('click',fn);
  return b;
}

export function mountAndroidFeatures({bridge,dom,state,enterRoom,leaveRoom,setJoinNotice,setDrawerOpen,
    box,getClient,toast,pause,frameChanged,stopDrawing,closeStageMedia,openMedia,editControls,cameraBack,motionPad}) {
  const html=document.documentElement;
  const css=node(document.head,'link');
  css.rel='stylesheet';
  css.href=new URL('../styles/android-features.css?v=195',import.meta.url).href;
  const home=node(dom.joinForm,'section',null,'android-home');
  const shortcuts=node(home,'div');
  button(shortcuts,'📷 Ler QR Code',()=>bridge.ui('scan'),'android-scan');
  const open=()=>{
    document.querySelector('#social-toolbar:not([hidden]) .social-close')?.click();
    update.hidden=inRoom();
    startMotion.hidden=!inRoom();
    settings.showModal();
    pause();
  };
  button(shortcuts,'Celular',open,'android-settings');
  button(home,'✦ Controle por movimento',()=>bridge.ui('motion'),'android-motion');
  node(home,'small','Ao ler o QR, você entra com o microfone desligado.');
  const recent=node(home,'details',null,'android-recent');
  node(recent,'summary','Salas recentes e favoritas');
  const list=node(recent,'div');
  const settings=node(document.body,'dialog',null,'android-phone');
  settings.setAttribute('aria-label','Preferências do celular');
  node(settings,'h2','Meu celular');
  if (editControls) {
    button(settings,'Editar meus controles',()=>{
      settings.close();
      editControls();
    },'android-edit-controls');
    node(settings,'p','Escolha o perfil do console. Arraste os botões ou toque para remapear. Os ajustes ficam neste celular.');
  }
  const startMotion=button(settings,'Como usar o giroscópio',()=>{},'android-gyro');
  startMotion.hidden=true;
  const roomMotion=attachRoomMotion({getClient,bridge,dom,motionPad,toast,startButton:startMotion,
    close:()=>{settings.close();setDrawerOpen(false);}});
  const prefs=phonePrefs(read(PREFS));
  let rooms=roomHistory(read(HISTORY)), pipButton, lastPlaying, lastTurn='', lastPress, lastTouch=-Infinity;
  const inRoom=()=>state.view==='room';
  function preferences() {
    html.dataset.phoneProfile=prefs.profile;
    bridge.ui(['prefs',prefs.profile,prefs.lock,+prefs.tactile,+prefs.pip].join('|'));
  }
  function change() { store(PREFS,prefs); preferences(); pause(); }
  function select(title,items,key) {
    const label=node(settings,'label',title);
    const input=node(label,'select',null,'phone-'+key);
    for (const [value,name] of Object.entries(items)) node(input,'option',name).value=value;
    input.value=prefs[key];
    input.addEventListener('change',()=>{prefs[key]=input.value;change();});
  }
  function toggle(title,key) {
    const label=node(settings,'label',title);
    const input=node(label,'input',null,'phone-'+key);
    input.type='checkbox';
    input.checked=prefs[key];
    input.addEventListener('change',()=>{prefs[key]=input.checked;change();});
  }
  select('Perfil do celular',profiles,'profile');
  select('Orientação',locks,'lock');
  const netCtrl = createNetworkProfileController({
    onApply(info) {
      html.dataset.netKind = info.kind || 'other';
      html.dataset.netMode = info.mode || 'auto';
      if (info.mode === 'auto' && info.recommendedMode === 'cellular-eco' && prefs.profile === 'auto') {
        html.dataset.phoneProfile = 'battery';
        bridge.ui(['prefs', 'battery', prefs.lock, +prefs.tactile, +prefs.pip].join('|'));
      } else if (prefs.profile === 'auto') {
        html.dataset.phoneProfile = 'auto';
        bridge.ui(['prefs', 'auto', prefs.lock, +prefs.tactile, +prefs.pip].join('|'));
      }
      pause();
    },
    onHandover(kind) {
      if (inRoom()) {
        toast(kind === 'wifi' ? '📶 Trocou para Wi-Fi — reconectando sem sair da sala…' : '📡 Trocou para 4G/5G — reconectando em modo economia…');
        recoverAndroidRoom(getClient(), 'handover');
      }
    },
    notify: toast,
  });
  const netLabel = node(settings, 'label', 'Perfil automático de rede (Wi-Fi / 4G)');
  const netSel = node(netLabel, 'select', null, 'phone-net-mode');
  for (const [val, txt] of [['auto', 'Automático (Wi-Fi Máx / 4G Economia)'], ['max', 'Sempre Máxima (60 FPS)'], ['eco', 'Sempre Economia de Dados (30 FPS)']]) {
    node(netSel, 'option', txt).value = val;
  }
  netSel.value = netCtrl.getMode();
  netSel.addEventListener('change', () => netCtrl.setMode(netSel.value));

  const frame=mountPhoneFrame(dom,state,settings,frameChanged,toast,stopDrawing,openMedia);
  toggle('Vibrar ao tocar nos botões','tactile');
  toggle('Vídeo em janela (PiP)','pip');
  node(settings,'p','O perfil só ajusta esta tela. A economia também pausa a decoração. A vibração do controle físico é independente.');
  const update=button(settings,'Verificar atualização',()=>{settings.close();if(!bridge.ui('update')) toast('Não foi possível verificar a atualização. Tente novamente.');},'android-update');
  button(settings,'Concluir',()=>settings.close(),'phone-done');
  settings.addEventListener('close',pause);
  function history(code,action) {
    rooms=roomHistory(rooms,code,action);
    store(HISTORY,rooms);
    drawRooms();
  }
  function drawRooms() {
    recent.hidden=!rooms.length;
    list.replaceChildren();
    for(const entry of rooms) {
      const row=node(list,'div');
      const favorite=button(row,entry.star?'★':'☆',()=>history(entry.code,'star'));
      favorite.setAttribute('aria-pressed',String(entry.star));
      favorite.setAttribute('aria-label',entry.star?'Remover dos favoritos':'Favoritar');
      button(row,entry.code,()=>{
        dom.joinMic.checked=false;
        dom.codeInput.value=entry.code;
        enterRoom(entry.code,dom.nameInput.value||'Convidado');
      });
      button(row,'×',()=>history(entry.code,'forget')).setAttribute('aria-label','Esquecer sala');
    }
  }
  drawRooms();
  // Convites externos não interrompem a partida nem ativam o microfone.
  function invited(code) {
    if(!valid(code)) return;
    if(inRoom()) {
      toast('Convite recebido. Saia da sala atual para usar o novo código.');
    } else {
      setJoinNotice('Convite pronto. Toque em Entrar para participar.');
    }
    dom.codeInput.value=code;
    dom.joinMic.checked=false;
    if(!inRoom()) dom.joinBtn.scrollIntoView({block:'nearest'});
  }
  function sync() {
    frame.sync();
    const active=inRoom();
    const video=state.wpActive ? dom.wpVideo : state.hasRemoteVideo ? dom.video : null;
    const playing=cleanVideo(active,video,state.curtainActive||box()||dom.stage.classList.contains('pad-playing'));
    const hidePip=!(playing && prefs.pip);
    if(pipButton && pipButton.hidden!==hidePip) pipButton.hidden=hidePip;
    const key=active ? (playing?'1':'0') : '';
    if(key!==lastPlaying) {
      if(!active||bridge.ui('playing|'+key)) lastPlaying=key;
      if(!active) {lastTurn='';lastPress=null;}
    }
    const source=playing ? video.id : '';
    if(html.dataset.pipVideo!==source) html.dataset.pipVideo=source;
  }
  for (const v of [dom.video,dom.wpVideo]) {
    for (const event of ['playing','pause','emptied','ended','loadeddata']) v.addEventListener(event,sync);
  }
  function closeAction() {
    const dialog=document.activeElement?.closest?.('dialog[open]:not(#kamibox-controller)') ||
      [...document.querySelectorAll('dialog[open]:not(#kamibox-controller)')].at(-1);
    if(dialog) return ()=>{
      if(dialog.dispatchEvent(new Event('cancel',{cancelable:true})) && dialog.open) dialog.close();
    };
    if(closeStageMedia?.()) return ()=>{};
    if(box()) return null;
    const toolbar=document.getElementById('social-toolbar');
    if(toolbar && !toolbar.hidden) return ()=>toolbar.querySelector('.social-close')?.click();
    if(state.drawerOpen) return ()=>setDrawerOpen(false);
    if(cameraBack?.()) return ()=>{};
    if(document.fullscreenElement) return ()=>document.exitFullscreen().catch(()=>{});
    if(dom.stageWrap.classList.contains('is-stage-expanded')) return ()=>dom.stageWrap.classList.remove('is-stage-expanded');
    return null;
  }
  function back() {
    const close=closeAction(), now=performance.now();
    const result=backDecision(inRoom(),!!close,lastPress,now);
    lastPress=null;
    if(result==='close') return close();
    if(result==='exit') return bridge.ui('exit');
    if(result==='leave') return leaveRoom();
    lastPress=now;
    const text='Pressione novamente para sair da sala';
    const dialog=document.querySelector('#kamibox-controller[open]');
    if(!dialog) return toast(text);
    document.getElementById('phone-back')?.remove();
    const warning=node(dialog,'output',text,'phone-back');
    setTimeout(()=>warning.remove(),2000);
  }
  document.addEventListener('pointerdown',e=>{
    if(!prefs.tactile||document.hidden||!inRoom()||e.button!==0||!e.isTrusted) return;
    const b=e.target.closest?.('.pad-hud .pad-key, #kamibox-controller button');
    if(!b || b.disabled) return;
    const now=performance.now();
    if(now-lastTouch<38) return;
    const key=b.dataset.action||'';
    if(/stick|axis/.test(key)) return;
    lastTouch=now;
    const kind=box()?'confirm':/^[lr][bt12]$/i.test(key)?'bumper':/start|select/.test(key)?'heavy':'tap';
    queueMicrotask(()=>bridge.ui('haptic|'+kind));
  },{passive:true,capture:true});
  bridge.bindFeatures(cmd=>{
    if(cmd.startsWith('gyro|')) return roomMotion(cmd.slice(5));
    if(cmd==='ready') { preferences(); bridge.ui('ready');lastPlaying=null;sync(); }
    else if(cmd==='back') back();
    else if(cmd.startsWith('invite|')) invited(cmd.slice(7));
    else if(cmd.startsWith('qr|')) {
      const code=cmd.slice(3);
      if(!valid(code)||inRoom()) return;
      dom.codeInput.value=code;
      dom.joinMic.checked=false;
      enterRoom(code,dom.nameInput.value||'Convidado');
    }
    else if(cmd==='network'||cmd==='resume') {
      lastPress=null;
      if(inRoom()) recoverAndroidRoom(getClient(),cmd);
    } else if(cmd.startsWith('net|')||cmd.startsWith('handover|')) {
      const parts = cmd.split('|');
      const isHandover = parts[0] === 'handover';
      netCtrl.onNativeNet(parts[1] || 'other', parts[2] === '1', isHandover);
    } else if(cmd.startsWith('mw|')) {
      html.dataset.multiWindow = String(cmd === 'mw|1');
      sync();
      frameChanged?.();
    } else if(cmd.startsWith('pip|')) {
      html.dataset.androidPip=String(cmd==='pip|1');
      sync();
      pause();
    } else if(cmd==='nopip') toast('Ative a permissão de janela flutuante do KamiHub para usar o PiP.');
  });
  return {
    toggleMotion:()=>startMotion.click(),
    frame, sync, remember:code=>history(code,'visit'),
    pauseDecor:()=>prefs.profile==='battery'||settings.open||html.dataset.androidPip==='true',
    attach(toolbar) {
      if(!toolbar) return;
      button(toolbar,'Meu celular',open,'android-settings-room');
      pipButton=button(toolbar,'Vídeo em janela',()=>{
        toolbar.querySelector('.social-close')?.click();
        bridge.ui('pip');
      },'android-pip');
      sync();
    },
    turn(next) {
      const key=turnKey(next);
      if(key && key!==lastTurn) bridge.ui('turn');
      if(key||!next||next.phase==='closed') lastTurn=key;
    },
  };
}
