import { createKamiVoicePlayer } from './kami-voice-player.js?v=162';
import { validKamiVoicePacket } from './social-wire.js?v=162';
import { createKamiVoiceWire } from './kami-voice-wire.js?v=162';

const PREFS = 'kamibox.voice.v1';
const MODES = new Map([['auto','Automático neural'], ['api','API de estúdio'], ['retro','Só retrô 16-bit'], ['mute','Mudo · só legenda']]);
const NAMES = {neural:'Neural pt-BR', studio:'Estúdio', retro:'Retrô 16-bit', mute:'Só legenda'};
const EXAMPLES = {
  classico:['Vamos aos votos!', 'animada'], zoeira:['Você tem certeza disso?', 'desconfiada'],
  caos:['Valendo tudo! Rodada final!', 'aplaudindo'], terror:['Eu ouvi passos no corredor…', 'terror'],
};

export function readVoicePrefs(storage = globalThis) {
  let p;
  try { p = JSON.parse(storage.localStorage.getItem(PREFS)); } catch { /* web privada */ }
  return {
    mode: MODES.has(p?.mode) ? p.mode : 'auto', muted: p?.muted === true, sfx: p?.sfx !== false,
    volume: Number.isFinite(p?.volume) ? Math.max(0, Math.min(1, p.volume)) : 0.85,
  };
}

// O provedor nunca é chamado pelo navegador. A rota recusa origens externas e não devolve credenciais.
export async function voicePost(path, body, signal) {
  const response = await fetch('/api/kamibox/voz' + path, {
    method:'POST', mode:'same-origin', cache:'no-store', redirect:'error', signal,
    headers:{'Content-Type':'application/json','X-Kami-Local':'1'}, body:JSON.stringify(body),
  });
  if (!response.ok) throw new Error('Pedido de voz recusado');
  return response.json();
}

// Última proteção para um daemon que deixou de responder. Nunca contorna uma
// recusa HTTP (origem, limite de requisições ou texto inválido).
export function emergencyVoice({text,emotion,persona,mode}) {
  if (typeof text!=='string' || text.length>360 || !/\p{L}|\p{N}/u.test(text)) return null;
  if (persona==='terror') emotion='terror';
  const slow=emotion==='terror';
  let rhythm='';
  for (const c of text) {
    rhythm += '.?!…'.includes(c) ? '0000' : ',;:'.includes(c) ? '00' :
      /\s/u.test(c) ? '0' : /[aeiouáéíóúãõâêô]/iu.test(c) ? '3' : '1';
  }
  rhythm+='0';
  const ticks=Math.max(5,Math.min(200,Math.round(rhythm.length*(slow?1.2:1))));
  const envelope=Array.from({length:ticks},(_,i)=>i===ticks-1?'0':rhythm[Math.floor(i*rhythm.length/ticks)]).join('');
  const speechId=Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('');
  const line={speechId,text,emotion,durationMs:ticks*60,envelope,kind:mode==='mute'?'mute':'retro',pitch:slow?84:102};
  return validKamiVoicePacket({...line,op:'start',sent:0,start:90,size:0}) ? {...line,audio:''} : null;
}

function el(tag, cls, text) {
  const node=document.createElement(tag);
  node.className=cls;
  if (text) node.textContent=text;
  return node;
}
function button(text, action, signal) {
  const b=el('button','btn btn-xs',text);
  b.type='button';
  b.addEventListener('click',action,{signal});
  return b;
}
function picker(label, entries) {
  const select=el('select','px-input');
  select.setAttribute('aria-label',label);
  for (const [value,text] of entries) select.add(new Option(text,value));
  return select;
}

export function mountKamiVoice(ctx) {
  const { signal, isHost, getClient }=ctx;
  const host=()=>ctx.desktop && isHost();
  const client=getClient();
  let prefs=readVoicePrefs(), pending, hide, effect, destroyed=false;
  const bar=el('details','kv-controls');
  const heading=el('summary','', 'Voz da Kami');
  const menu=el('div','kv-menu');
  const status=el('output','kv-status');
  const hud=el('aside','kv-speech');
  const portrait=el('div','kv-face');
  const caption=el('span','kv-caption');
  const body=el('div','kv-line');
  body.append(el('strong','', 'Kami'),caption);
  hud.hidden=true;
  hud.append(portrait,body);
  ctx.stage.append(hud);
  const player=createKamiVoicePlayer({
    portrait,caption,isHost,hasStream:ctx.videoActive,isQuiet:ctx.isQuiet,
  });
  function stop() {
    window.removeEventListener('pointerup',unlock,true);
    clearTimeout(hide);
    clearTimeout(effect);
    hud.hidden=true;
    player.stop();
    player.stopChime();
  }
  function play(cue, at=performance.now()) {
    stop();
    // A voz retrô pode iniciar sincronicamente durante play.
    hud.dataset.kind=cue.kind;
    hud.dataset.speechId=cue.speechId;
    if (cue.kind!=='mute' && (!prefs.muted || prefs.sfx)) {
      const context=unlock();
      if (context && context.state!=='running') {
        // Se o navegador exigir um gesto, reagir somente enquanto há uma fala.
        window.addEventListener('pointerup',unlock,{once:true,signal,capture:true});
      }
    }
    if (!player.play(cue,at)) return false;
    hud.hidden=false;
    status.textContent=NAMES[cue.kind] || 'Fala da Kami';
    const remaining=at+cue.durationMs-performance.now();
    if (cue.kind!=='mute' && remaining>0 && prefs.sfx) {
      effect=setTimeout(()=>{ if (prefs.sfx) player.chime(); },Math.max(0,at-performance.now()-65));
    }
    hide=setTimeout(()=>{
      hud.hidden=true;
      window.removeEventListener('pointerup',unlock,true);
    },Math.max(0,remaining)+1100);
    return true;
  }
  const wire=createKamiVoiceWire({getClient,isHost:host,play,stop});
  function unlock() {
    return player.unlock(client.audioCtx);
  }
  // Fora do show, cliques no app ou toques no controle não devem criar um mixer.
  for (const type of ['pointerup','keydown']) bar.addEventListener(type,unlock,{signal,capture:true});
  const mode=picker('Modo de voz da sala',MODES);
  const demo=picker('Personalidade da prévia',[['classico','Clássico'],['zoeira','Zoeira'],['caos','Caos'],['terror','Terror']]);
  const volume=el('input','kv-volume');
  volume.type='range'; volume.min='0'; volume.max='100';
  volume.setAttribute('aria-label','Volume da Kami');
  const percent=el('span','kv-percent');
  const local=el('div','kv-row');
  const mute=button('',()=>{unlock();save({muted:!prefs.muted});},signal);
  const sfx=button('',()=>{unlock();save({sfx:!prefs.sfx});if(prefs.sfx)player.chime();},signal);
  mute.dataset.action='mute'; sfx.dataset.action='sfx';
  local.append(mute,sfx);
  const level=el('label','kv-row','Volume');
  level.append(volume,percent);
  menu.append(local,level);
  const tools=el('div','kv-tools');
  const hint=el('small','kv-hint','No modo API, o estúdio configurado recebe o texto da fala e pode cobrar pelo uso.');
  const samples=el('div','kv-row');
  function example(share) {
    unlock();
    const [text,emotion]=EXAMPLES[demo.value];
    void speak(text,{persona:demo.value,emotion,share});
  }
  samples.append(button('Só para mim',()=>example(false),signal),button('Ouvir na sala',()=>example(true),signal));
  tools.append(el('span','','Modo de voz da sala'),mode,hint,el('span','','Testar voz'),demo,samples);
  menu.append(tools,status);
  bar.append(heading,menu);
  ctx.toolbar.append(bar);
  function reflect() {
    mode.value=prefs.mode;
    hint.hidden=prefs.mode!=='api';
    percent.textContent=Math.round(100*prefs.volume)+'%';
    volume.value=String(Math.round(100*prefs.volume));
    mute.textContent=prefs.muted?'Voz desligada':'Voz ligada';
    sfx.textContent=prefs.sfx?'Efeitos ligados':'Efeitos desligados';
    mute.setAttribute('aria-pressed',String(!prefs.muted));
    sfx.setAttribute('aria-pressed',String(prefs.sfx));
    player.setVolume(prefs.volume);
    player.setMuted(prefs.muted);
    if (!prefs.sfx) player.stopChime();
  }
  function save(part) {
    prefs={...prefs,...part};
    try { localStorage.setItem(PREFS,JSON.stringify(prefs)); } catch { /* vale para esta sala */ }
    reflect();
  }
  volume.addEventListener('input',()=>save({volume:Number(volume.value)/100}),{signal});
  mode.addEventListener('change',()=>{
    if (!host()) return;
    cancel();
    save({mode:mode.value});
    status.textContent='Modo salvo.';
  },{signal});
  reflect();
  function cancel() {
    pending?.abort();
    pending=null;
    wire.stop();
    stop();
  }
  // Só a fala pública é encaminhada. Dados privados da rodada não integram o pacote.
  async function speak(text,{emotion='animada',persona='classico',share=true}={}) {
    if (destroyed || !host() || getClient()!==client) return false;
    pending?.abort();
    const job=pending=new AbortController();
    const timer=setTimeout(()=>job.abort(),3450);
    const chosen=prefs.mode;
    status.textContent='Preparando voz…';
    try {
      const request={text,emotion,persona,mode:chosen};
      let cue;
      try {
        cue=await voicePost('',request,job.signal);
      } catch (error) {
        if (pending!==job || destroyed || (!job.signal.aborted && !(error instanceof TypeError))) throw error;
        cue=emergencyVoice(request);
        if (!cue) throw error;
      }
      if (pending!==job || destroyed || !host() || getClient()!==client) return false;
      const ok=share ? wire.speak(cue) : play(cue);
      if (!ok) status.textContent='Fala indisponível nesta sala.';
      else if (cue.kind==='retro' && chosen!=='retro') status.textContent='Usando a voz retrô enquanto a voz escolhida está indisponível.';
      return ok;
    } catch {
      if (pending===job && !destroyed) status.textContent='Não foi possível preparar a fala.';
      return false;
    } finally {
      clearTimeout(timer);
      if (pending===job) pending=null;
    }
  }
  function refresh() {
    const hideTools=!host();
    if (tools.hidden!==hideTools) tools.hidden=hideTools;
    player.refresh();
    wire.refresh();
  }
  refresh();
  return {
    speak, narrate:({fala},options)=>speak(fala,options),
    unlock, setMusicGain:player.setMusicGain, stop:cancel,
    getAudio:()=>({...prefs}),
    toggleVoice:()=>mute.click(), toggleSfx:()=>sfx.click(),
    setLevel:value=>{if(Number.isFinite(value))save({volume:Math.max(0,Math.min(1,value))});},
    setMode:value=>{
      if (host() && MODES.has(value)) {
        mode.value=value;
        mode.dispatchEvent(new Event('change'));
      }
    },
    sync:wire.sync,receive:wire.receive,refresh,
    destroy() {
      destroyed=true;
      pending?.abort();
      wire.destroy(); stop(); player.destroy(); bar.remove(); hud.remove();
    },
  };
}
