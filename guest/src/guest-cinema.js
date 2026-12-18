import { saveCanvas } from './guest-profile.js?v=141';

function timestamp(input) {
  const m = /^(?:(\d{1,3}):)?([0-5]\d):([0-5]\d)[,.](\d{3})$/.exec(input);
  return m ? Number(m[1] || 0)*3600 + Number(m[2])*60 + Number(m[3]) + Number(m[4])/1000 : NaN;
}

export function parseGuestCues(raw) {
  if (typeof raw !== 'string' || raw.length > 2097152) return [];
  const cues = [];
  for (const block of raw.replace(/^\uFEFF/, '').replace(/\r\n?/g,'\n').split(/\n{2,}/)) {
    if (/^(WEBVTT|NOTE|STYLE|REGION)\b/.test(block)) continue;
    const lines = block.split('\n',10);
    const i = lines.findIndex(l => l.includes('-->'));
    if (i < 0 || i > 1) continue;
    const [a,b] = lines[i].trim().split('-->');
    const start = timestamp(a.trim()), end = timestamp(b.trim().split(/\s/,1)[0]);
    if (!(end > start)) continue;
    const text = lines.slice(i+1).join('\n').slice(0,600).replace(/<[^>]*>/g,'').trim();
    if (text) cues.push({start,end,text});
    if (cues.length > 20000) return [];
  }
  return cues.sort((a,b) => a.start-b.start);
}

export function subtitleAt(cues,time) {
  let lo=0, hi=cues.length;
  while (lo < hi) {
    const mid=(lo+hi)>>>1;
    if (cues[mid].start <= time) lo=mid+1;
    else hi=mid;
  }
  const cue=cues[lo-1];
  return cue && time < cue.end ? cue.text : '';
}

function add(parent,tag,id,text='') {
  const el=document.createElement(tag);
  if (id) el.id=id;
  if (tag==='button') {
    el.type='button';
    el.className='guest-btn guest-btn-sm';
  }
  el.textContent=text;
  parent.append(el);
  return el;
}

export function mountGuestCinema({dom,state,android,pause,session,applySync,ready}) {
  const video=dom.wpVideo, caption=dom.wpCaption;
  const dialog=add(document.body,'dialog','guest-cinema');
  dialog.className='guest-files';
  dialog.setAttribute('aria-labelledby','gf-heading');
  const head=add(dialog,'header');
  add(head,'h2','gf-heading','Cinema');
  const close=add(head,'button',null,'Fechar');
  close.onclick=()=>dialog.close();
  const controls=add(dialog,'div');
  controls.className='gf-buttons';
  const pick=add(dom.stage,'button','wp-pick');
  pick.hidden=true;
  const choose=add(controls,'button','wp-choose','Escolher vídeo');
  const subtitles=add(controls,'button','wp-subtitles','Abrir legenda');
  const clear=add(controls,'button','wp-subtitles-off','Usar legenda da sala');
  const opt=add(controls,'button','gf-buffer');
  const rewind=add(controls,'button','gf-replay','Rever 10s');
  const replay=add(dialog,'video','gf-player');
  replay.hidden=true;
  replay.playsInline=true;
  replay.muted=true;
  const note=add(dialog,'p','gf-note');
  add(dialog,'h3',null,'Lembrança da sessão');
  const title=add(dialog,'input','gf-title');
  title.className='guest-input';
  title.setAttribute('aria-label','Título da lembrança');
  title.maxLength=48;
  const row=add(dialog,'div');
  row.className='gf-buttons';
  const preview=add(dialog,'div','gf-art');
  const save=add(dialog,'button','gf-save','Baixar PNG');
  save.hidden=true;
  const status=add(dialog,'p','gf-status');
  status.setAttribute('role','status');

  let local=false, source='', pending=null, cues=[], remote='', revision=0;
  let recorder=null, replayEnd=0, art='', drawing=0;
  function file(id,accept) {
    const input=add(dom.stage,'input',id);
    input.type='file';
    input.accept=accept;
    input.hidden=true;
    return input;
  }
  const movie=file('wp-movie','video/mp4,video/webm,video/x-matroska,.mkv,.mp4,.webm');
  const subs=file('wp-sub','text/vtt,application/x-subrip,text/plain,.srt,.vtt');
  function select(input) { input.value=''; input.click(); }
  pick.onclick=choose.onclick=()=>select(movie);
  subtitles.onclick=()=>select(subs);

  function showCaption() {
    const text=cues.length ? subtitleAt(cues,video.currentTime) : remote;
    if (caption.textContent !== text) caption.textContent=text;
    caption.classList.toggle('hidden',!text);
  }
  video.addEventListener('timeupdate',()=>{ if (cues.length) showCaption(); });
  video.addEventListener('seeked',()=>{ if (cues.length) showCaption(); });
  clear.onclick=()=>{
    revision++;
    cues=[];
    showCaption();
    clear.hidden=true;
    status.textContent='Legenda local removida.';
  };
  subs.onchange=async()=>{
    const f=subs.files[0], run=++revision;
    subs.value='';
    if (!f || !state.wpActive) return;
    try {
      if (!/\.(srt|vtt)$/i.test(f.name) || !f.size || f.size>2097152) throw Error();
      const parsed=parseGuestCues(await f.text());
      if (!parsed.length) throw Error();
      if (run!==revision) return;
      cues=parsed;
      clear.hidden=false;
      showCaption();
      dialog.close();
    } catch {
      if (run===revision) status.textContent='Escolha uma legenda SRT ou VTT válida de até 2 MB.';
    }
  };

  function release() {
    if (source) URL.revokeObjectURL(source);
    source='';
  }
  function retry(label) {
    pick.textContent=label;
    pick.hidden=false;
    if (dialog.open) status.textContent=label;
  }
  movie.onchange=()=>{
    const f=movie.files[0];
    movie.value='';
    if (!f || !local) return;
    if (!/\.(mp4|webm|mkv)$/i.test(f.name) || !f.size || f.size>32*2**30 ||
        (f.type && !/^video\//i.test(f.type) && f.type!=='application/octet-stream')) {
      retry('Escolha um vídeo MP4, WebM ou MKV de até 32 GB.');
      return;
    }
    stopReplay();
    release();
    source=URL.createObjectURL(f);
    video.src=source;
    video.load();
    pick.hidden=true;
    dialog.close();
  };
  video.addEventListener('error',()=>{
    if (!source || video.src!==source || !video.error) return;
    release();
    retry('Vídeo incompatível com o aparelho. Escolher outro');
  });
  video.addEventListener('loadedmetadata',()=>{
    if (!local || !source || video.currentSrc!==source) return;
    ready();
    if (pending) applySync({...pending,action:'seek',type:'wp-sync'});
  });

  function stopReplay() {
    if (replay.hasAttribute('src')) {
      replay.pause();
      replay.removeAttribute('src');
      replay.load();
    }
    replay.hidden=true;
    recorder?.revokeReplayUrl();
  }
  function canRecord() {
    return !document.hidden && state.hasRemoteVideo && !state.wpActive && !state.curtainActive &&
      !dom.stage.classList.contains('pad-playing') && !navigator.connection?.saveData &&
      dom.video.srcObject?.getVideoTracks().some(track=>track.readyState==='live');
  }
  function refresh() {
    choose.hidden=!local;
    subtitles.hidden=!state.wpActive;
    clear.hidden=!cues.length;
    opt.hidden=!canRecord();
    opt.textContent=recorder?'Desativar Rever 10s':'Ativar Rever 10s';
    rewind.hidden=!(state.wpActive && video.readyState>=1) && !recorder;
    note.textContent=state.wpActive?'A legenda local é só sua. Rever não altera o tempo da sala.':
      opt.hidden?'Abra uma sessão de cinema para rever o vídeo.':
        'Rever mantém só a imagem dos últimos segundos na memória deste aparelho.';
  }
  function discard() {
    stopReplay();
    recorder?.destroy();
    recorder=null;
    if (dialog.open) refresh();
  }
  document.addEventListener('visibilitychange',()=>{ if (document.hidden) discard(); });
  opt.onclick=async()=>{
    if (recorder) { discard(); return; }
    opt.disabled=true;
    const stream=dom.video.srcObject;
    try {
      const {createInstantRewind}=await import('./instant-rewind.js?v=141');
      if (!dialog.open || stream!==dom.video.srcObject || !canRecord()) return;
      const buffer=createInstantRewind();
      buffer.setOptIn(true);
      const result=buffer.start(new MediaStream(stream.getVideoTracks()));
      if (!result.ok) { buffer.destroy(); status.textContent=result.message; return; }
      recorder=buffer;
      status.textContent='Ativado. Aguarde alguns segundos para rever.';
      refresh();
    } catch { status.textContent='Este aparelho não permite rever a transmissão.'; }
    finally { opt.disabled=false; }
  };
  replay.ontimeupdate=()=>{ if (replay.currentTime>=replayEnd) stopReplay(); };
  replay.onended=stopReplay;
  rewind.onclick=async()=>{
    stopReplay();
    if (state.wpActive && video.readyState>=1) {
      replayEnd=video.currentTime;
      if (!replayEnd) { status.textContent='O vídeo ainda está no início.'; return; }
      replay.src=video.currentSrc;
      replay.currentTime=Math.max(0,replayEnd-10);
    } else {
      const clip=recorder?.createReplayUrl();
      if (!clip?.ok) { status.textContent=clip?.message||'Ative Rever 10s primeiro.'; return; }
      replayEnd=10;
      replay.src=clip.url;
    }
    replay.hidden=false;
    status.textContent='Reprise local sem áudio';
    try { await replay.play(); }
    catch { if (!replay.hidden) { status.textContent='Não foi possível rever este vídeo.'; stopReplay(); } }
  };

  async function draw(tool) {
    const id=++drawing;
    art=tool;
    save.hidden=true;
    const {render,toCanvas}=await import('./kami_ai_studio.js?v=141');
    if (!dialog.open || id!==drawing) return;
    const theme=document.documentElement.dataset.tema;
    const canvas=toCanvas(render({tool,title:title.value.trim()||'Noite de cinema',
      subtitle:'Uma sessão com a turma do KamiHub',participants:session().names,
      date:new Date().toLocaleDateString('pt-BR',{day:'2-digit',month:'2-digit',year:'2-digit'}),
      theme:['terror','natal'].includes(theme)?theme:'neutro',
      frameStyle:theme==='terror'?'terror_gotico':theme==='natal'?'natal_ouro':'cinema_classico'}),4);
    preview.replaceChildren(canvas);
    save.hidden=false;
    status.textContent='';
  }
  for (const [tool,label] of [['ticket','Ingresso'],['postcard','Cartão-postal']]) {
    add(row,'button','gf-'+tool,label).onclick=()=>draw(tool).catch(()=>{status.textContent='Erro ao gerar a lembrança.';});
  }
  title.oninput=()=>{ drawing++; preview.replaceChildren(); save.hidden=true; };
  save.onclick=async()=>{
    save.disabled=true;
    try {
      status.textContent=await saveCanvas(preview.firstChild,'KamiHub-'+(art==='ticket'?'Ingresso':'Cartao')+'.png',android);
    } catch (error) { status.textContent=error.message; }
    finally { save.disabled=false; }
  };
  dialog.onclose=()=>{ stopReplay(); drawing++; preview.replaceChildren(); save.hidden=true; pause(); };
  function reset() {
    revision++;
    local=false;
    pending=null;
    remote='';
    cues=[];
    pick.hidden=true;
    if (dialog.open) dialog.close();
    release();
    discard();
  }
  window.addEventListener('pagehide',reset);
  return {
    reset, discard,
    guard(){ if (recorder && !canRecord()) discard(); },
    attach(toolbar) {
      add(toolbar,'button','guest-cinema-open','Cinema e PNGs').onclick=()=>{
        toolbar.querySelector('.social-close').click();
        title.value=(state.wpTitle || session().title || 'Noite de cinema').slice(0,48);
        status.textContent='';
        refresh();
        dialog.showModal();
        pause();
      };
    },
    begin(msg,isLocal) {
      reset();
      local=isLocal;
      if (local) {
        pending=msg;
        video.pause();
        video.removeAttribute('src');
        video.load();
        retry('Escolher minha cópia do filme');
      }
    },
    hold(msg) {
      if (!local) return false;
      pending=msg;
      return !source || video.readyState<1;
    },
    caption(text) { remote=text.slice(0,600); showCaption(); }
  };
}
