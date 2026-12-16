// O vídeo e suas trilhas continuam intactos. As coordenadas na rede são da fonte, antes do crop.
import { renderWorld } from './kami_world_assets.js?v=132';

const filters = ['clean', 'crt', 'film'];
const filterNames = ['Limpo', 'CRT', '35 mm'];
const reactions = {
  popcorn: ['🍿', 'Comer pipoca'], scare: ['😱', 'Levar um susto'],
  heart: ['❤️', 'Mandar coração'], laugh: ['😂', 'Rir'],
};
const stamps = ['QUE?!?', 'SUSPEITO', 'F', 'SPOILER', 'CORRE!', 'CINEMA'];
// Quatro tons exclusivos do cabelo e da roupa do sprite. Mantém pele, cadeira e gestos intactos.
const threads = [
  [0x8cbde1,0x6782bd,0x48418c,0x302458], [0xd2fff5,0x66ebbf,0x259493,0x125168],
  [0xffedab,0xfcb253,0xc46436,0x783540], [0xffd6f0,0xf692c7,0xb54a9a,0x672762],
  [0xf2d3ff,0xc38bef,0x8457cd,0x482f85], [0xf8ff9d,0xb1e353,0x5f963b,0x236552],
  [0xffdc93,0xff8a64,0xdf4549,0x802244], [0xdbf8ff,0x75d5ff,0x4282cf,0x214580],
];
const yarn = new Map(threads[0].map((color,i)=>[color,i]));

export function seatColors(members) {
  const colors = new Map(), used = new Set();
  // A ordem de conexão na malha difere em cada aparelho.
  for (const {id,name} of [...members].sort((a,b)=>a.id < b.id ? -1 : a.id > b.id ? 1 : 0)) {
    let index = 0;
    for (const ch of String(name)) index = (index * 31 + ch.codePointAt(0)) % threads.length;
    while (used.size < threads.length && used.has(index)) index = (index+1) % threads.length;
    colors.set(id,index);
    used.add(index);
  }
  return colors;
}

export function seatSprite(recipe,index) {
  const sprite = renderWorld(recipe);
  const {data} = sprite;
  const colors = threads[index] || threads[0];
  for (let i=0;i<data.length;i+=4) {
    const swatch = yarn.get((data[i]<<16) | (data[i+1]<<8) | data[i+2]);
    if (swatch === undefined) continue;
    data[i] = colors[swatch] >> 16;
    data[i+1] = (colors[swatch] >> 8) & 255;
    data[i+2] = colors[swatch] & 255;
  }
  return sprite;
}
const unit = n => Number.isFinite(n) && n >= 0 && n <= 1;
const clamp = (n, max) => Math.min(Math.max(0,n), Math.max(0,max));

export const nextFilter = current => filters[(filters.indexOf(current) + 1) % filters.length];

export function validCinemaEvent(p) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return false;
  const exact = (...keys) => Object.keys(p).length === keys.length && keys.every(k => Object.hasOwn(p,k));
  if (p.kind === 'reaction') return exact('kind','reaction') && typeof p.reaction === 'string' &&
    Object.hasOwn(reactions, p.reaction);
  if (!unit(p.x) || !unit(p.y)) return false;
  if (p.kind === 'stamp') return exact('kind','x','y','stamp') && stamps.includes(p.stamp);
  return p.kind === 'bubble' && exact('kind','x','y','text') && typeof p.text === 'string' &&
    p.text.length > 0 && p.text.length <= 160 && p.text.trim() === p.text && [...p.text].length <= 80 &&
    !/[<>\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069]/u.test(p.text);
}

// Um carimbo e uma fala disputam a mesma janela de tempo. O ID é do canal, nunca do pacote.
export function cinemaGate(clock = () => performance.now()) {
  const times = new Map();
  return {
    allow(id, p) {
      if (!id || !validCinemaEvent(p)) return false;
      const now = clock();
      const lane = p.kind === 'reaction' ? 'reaction' : 'bubble';
      const table = times.get(id) || {};
      if (table[lane] > now) return false;
      table[lane] = now + (lane === 'reaction' ? 900 : 2200);
      times.set(id, table);
      return true;
    },
    forgetAbsent(ids) { for (const key of times.keys()) if (!ids.has(key)) times.delete(key); },
  };
}

export function cinemaGeometry(video, stage, fit, crop, computeVideoContentRect) {
  if (!video || !stage || !video.videoWidth || !video.videoHeight) return null;
  const b = video.getBoundingClientRect();
  const s = stage.getBoundingClientRect();
  // A borda da mini-prévia não faz parte dos pixels do vídeo.
  const width = video.clientWidth ?? b.width;
  const height = video.clientHeight ?? b.height;
  if (!width || !height) return null;
  const r = computeVideoContentRect(video,width,height,fit);
  const vx = b.left + (video.clientLeft || 0), vy = b.top + (video.clientTop || 0);
  const sx = s.left + (stage.clientLeft || 0), sy = s.top + (stage.clientTop || 0);
  const left = Math.max(vx,vx+r.x,sx), top = Math.max(vy,vy+r.y,sy);
  const right = Math.min(vx+width,vx+r.x+r.width,sx+(stage.clientWidth ?? s.width));
  const bottom = Math.min(vy+height,vy+r.y+r.height,sy+(stage.clientHeight ?? s.height));
  if (right <= left || bottom <= top) return null;
  const c = crop && [crop.x,crop.y,crop.w,crop.h].every(unit) && crop.w > 0 && crop.h > 0 &&
    crop.x+crop.w <= 1.000001 && crop.y+crop.h <= 1.000001 ? crop : {x:0,y:0,w:1,h:1};
  const visible = (x,y) => x >= left-.001 && y >= top-.001 && x <= right+.001 && y <= bottom+.001;
  return {
    left:left-sx, top:top-sy, width:right-left, height:bottom-top,
    toSource(x,y) {
      if (!visible(x,y)) return null;
      return {x:clamp(c.x + (x-vx-r.x)/r.width*c.w,1),y:clamp(c.y + (y-vy-r.y)/r.height*c.h,1)};
    },
    // Ponto relativo ao retângulo visível. Se a fonte saiu do crop, suprima o balão.
    toLayer(p) {
      const x = vx+r.x+(p.x-c.x)/c.w*r.width, y = vy+r.y+(p.y-c.y)/c.h*r.height;
      return visible(x,y) ? {x:x-left,y:y-top} : null;
    },
  };
}

function node(parent, tag, cls, text = '') {
  const el = document.createElement(tag);
  el.className = cls;
  if (text) el.textContent = text;
  parent.append(el);
  return el;
}
function button(parent, id, text, label, click) {
  const el = node(parent,'button','cfx-tool',text);
  el.type = 'button';
  if (id) el.id = 'cfx-'+id;
  el.title = label;
  el.setAttribute('aria-label',label);
  el.addEventListener('click',click);
  return el;
}
function option(parent, id, text, change) {
  const label = node(parent,'label','cfx-option');
  const box = node(label,'input','');
  box.type = 'checkbox';
  box.id = 'cfx-'+id;
  box.addEventListener('change',change);
  node(label,'span','',text);
  return box;
}

export function mountCinemaFx(ctx) {
  const { stage } = ctx;
  const gate = cinemaGate();
  const seats = new Map(), bubbles = new Map(), gestures = new Map();
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const still = () => motion.matches || ctx.isEco() || document.hidden;
  const tools = node(ctx.toolbar,'div','cfx-tools');
  const layer = node(stage,'div','cfx-layer');
  const row = node(stage,'div','cfx-row');
  const people = node(row,'div','cfx-people');
  const actions = document.createElement('div');
  actions.className = 'cfx-actions';
  let filter = 'clean', seated = false, video, rect, target, form, audio, observer, destroyed = false;
  const geometry = () => ctx.getVideo() && cinemaGeometry(ctx.getVideo(),stage,ctx.getFit(),ctx.getCrop(),ctx.computeVideoContentRect);
  const filterBtn = button(tools,'filter','','Mudar filtro de tela',() => {
    filter = nextFilter(filter);
    refresh();
  });
  const seatBtn = button(tools,'seats','Poltronas','Alternar primeira fileira',() => {
    seated = !seated;
    if (seated) hide.checked = false;
    refresh();
  });
  const sayBtn = button(tools,'say','Balão','Escrever ou carimbar no vídeo',aim);
  tools.append(actions);
  for (const [key,[icon,label]] of Object.entries(reactions)) {
    const b = button(actions,null,icon,label,() => transmit({kind:'reaction',reaction:key}));
    b.classList.add('cfx-react');
    b.dataset.action = key;
  }
  const opts = node(tools,'div','cfx-options');
  const hide = option(opts,'hide','Ocultar falas e reações',() => {
    if (hide.checked) {
      cancel();
      for (const item of [...bubbles.values(), ...gestures.values()]) item.stop();
    }
    refresh();
  });
  const sound = option(opts,'sound','Som retrô',() => {
    if (sound.checked && window.AudioContext) {
      try {
        audio ??= new AudioContext();
        audio.resume().catch(() => {sound.checked = false;});
      } catch {sound.checked = false;}
    }
    if (!audio) sound.checked = false;
  });
  function chirp() {
    if (!sound.checked || ctx.isQuiet() || still() || audio?.state !== 'running') return;
    const tone = audio.createOscillator(), gain = audio.createGain(), t = audio.currentTime;
    tone.type = 'square';
    tone.frequency.value = 784;
    tone.frequency.setValueAtTime(988,t+.035);
    gain.gain.value = .018;
    gain.gain.exponentialRampToValueAtTime(.0001,t+.095);
    tone.connect(gain).connect(audio.destination);
    tone.start(t);
    tone.stop(t+.1);
  }
  function cancel() {
    form?.remove(); target?.remove();
    target = form = null;
    sayBtn.setAttribute('aria-pressed','false');
  }
  function aim() {
    if (target || form) {cancel();return;}
    if (ctx.isInputCaptured?.()) return ctx.notify('Solte o controle remoto para usar o balão.');
    if (!geometry()) return ctx.notify('Abra o vídeo ou a mini-prévia para apontar.');
    hide.checked = false;
    ctx.closeToolbar?.();
    target = node(layer,'div','cfx-target');
    target.tabIndex = 0;
    sayBtn.setAttribute('aria-pressed','true');
    const hint = node(target,'div','cfx-hint','Toque na cena');
    button(hint,'cancel','×','Cancelar',cancel);
    target.addEventListener('click',e=>{
      if (!target || e.target !== target) return;
      const at = geometry()?.toSource(e.clientX,e.clientY);
      if (at) compose(at);
    });
    refresh();
    target.focus({preventScroll:true});
  }
  function compose(at) {
    target?.remove(); target = null;
    form = node(stage,'form','cfx-form');
    const line = node(form,'div','cfx-entry');
    const input = node(line,'input','');
    input.id = 'cfx-text';
    input.placeholder = 'Sua fala na cena…';
    input.setAttribute('aria-label','Fala de até 80 caracteres');
    input.maxLength = 160;
    input.autocomplete = 'off';
    input.addEventListener('input',()=> {
      if ([...input.value].length > 80) input.value = [...input.value].slice(0,80).join('');
    });
    const submit = button(line,'send','Enviar','Enviar fala',()=>{});
    submit.type = 'submit';
    button(line,'close','×','Cancelar',cancel);
    const quick = node(form,'div','cfx-quick');
    const extra=ctx.getStudioStamp?.();
    if(extra){
      const b=button(quick,null,extra.label,'Carimbar '+extra.label,()=>transmit({kind:'bubble',...at,text:extra.label}));
      b.classList.add('cfx-stamp','gg-stamp');
      b.dataset.stamp=extra.label;
    }
    for (const stamp of stamps) {
      const b = button(quick,null,stamp,'Carimbar '+stamp,()=>transmit({kind:'stamp',...at,stamp}));
      b.classList.add('cfx-stamp');
      b.dataset.stamp = stamp;
    }
    form.addEventListener('submit',e=>{
      e.preventDefault();
      transmit({kind:'bubble',...at,text:input.value.trim()});
    });
    input.focus({preventScroll:true});
  }
  function onKey(e) {
    if (!form && !target) return;
    if (e.key === 'Escape') {e.preventDefault();cancel();}
    else if (target && e.key === 'Enter') {
      e.preventDefault();
      const b = target.getBoundingClientRect();
      const at = geometry()?.toSource(b.left+b.width/2,b.top+b.height/2);
      if (at) compose(at);
    }
  }
  function transmit(p) {
    if (!validCinemaEvent(p)) return ctx.notify('Digite de 1 a 80 caracteres, sem < ou >.');
    const id = ctx.getClient()?.localPeerId;
    if (!id || !gate.allow(id,p)) return ctx.notify('Espere um instante antes da próxima reação.');
    cancel();
    display(id,p);
    ctx.send(p);
  }
  function transient(map,id,data,ms,onEnd) {
    map.get(id)?.stop();
    function stop() {
      clearTimeout(timer);
      map.delete(id);
      onEnd();
    }
    const timer = setTimeout(stop,ms);
    map.set(id,{...data,stop});
  }
  function display(id,p) {
    if (hide.checked || document.hidden) return;
    if (p.kind === 'reaction') {
      if (!seated) return;
      transient(gestures,id,{reaction:p.reaction},1800,drawSeats);
      drawSeats();
      return;
    }
    rect = geometry();
    if (!rect?.toLayer(p)) return;
    const el = node(layer,'div','cfx-bubble');
    const name = ctx.getParticipants().find(a=>a.id===id)?.name || 'Visitante';
    node(el,'strong','',String(name).slice(0,24));
    const text = node(el,'span','',p.text ?? p.stamp);
    if (p.kind === 'bubble' && ctx.getStudioStamp?.(id)?.label===p.text) el.classList.add('cfx-imprint','gg-stamp');
    else if (p.kind === 'stamp') el.classList.add('cfx-imprint');
    else if (!still()) text.style.animationTimingFunction = 'steps('+Math.min(25,[...p.text].length)+')';
    transient(bubbles,id,{el,p},4100,() => {el.remove(); if (!bubbles.size) layout();});
    layout();
    chirp();
  }
  function drawSeats() {
    if (row.hidden !== !seated) row.hidden = !seated;
    if (stage.dataset.seated !== String(seated)) stage.dataset.seated = String(seated);
    actions.hidden = !seated || hide.checked;
    if (!seated) {people.replaceChildren();seats.clear();return;}
    const members = ctx.getParticipants().slice(0,8);
    const colors = seatColors(members);
    const ids = new Set(members.map(m=>m.id));
    for (const [id,seat] of seats) if (!ids.has(id)) {seat.el.remove();seats.delete(id);}
    const theme = ctx.getTheme();
    for (const {id,name,speaking,avatarId} of members) {
      let seat = seats.get(id);
      if (!seat) {
        const el = node(people,'div','cfx-seat');
        el.dataset.peer = id;
        seat = {el,label:node(el,'span',''),canvas:node(el,'canvas','')};
        seats.set(id,seat);
      }
      const reaction = (!hide.checked && gestures.get(id)?.reaction) || (speaking?'speaking':'none');
      const color = colors.get(id);
      const key = JSON.stringify([theme,reaction,name,speaking,color,avatarId]);
      if (key === seat.key) continue;
      seat.key = key;
      if (ctx.createAvatarElement && (!seat.portrait || seat.avatarId !== avatarId)) {
        seat.portrait?.remove();
        seat.avatarId = avatarId;
        seat.portrait = ctx.createAvatarElement(avatarId, 18);
        seat.el.append(seat.portrait);
      }
      seat.el.dataset.reaction = reaction;
      seat.el.classList.toggle('cfx-speaking',!!speaking);
      seat.label.textContent = String(name).slice(0,18);
      seat.el.setAttribute('aria-label',seat.label.textContent + (speaking?' falando':''));
      const {data,w,h} = seatSprite({kind:'seat',theme,reaction,frame:1},color);
      if (seat.canvas.width !== w) seat.canvas.width = w;
      if (seat.canvas.height !== h) seat.canvas.height = h;
      seat.canvas.getContext('2d').putImageData(new ImageData(data,w,h),0,0);
    }
  }
  function layout() {
    layer.hidden = !target && !bubbles.size && filter === 'clean';
    if (layer.hidden) return;
    rect = geometry();
    if (!rect) {layer.hidden = true;cancel();return;}
    for (const k of ['left','top','width','height']) layer.style[k] = rect[k]+'px';
    layer.dataset.filter = filter;
    for (const {p,el} of bubbles.values()) {
      const pos = rect.toLayer(p);
      el.hidden = !pos;
      if (!pos) continue;
      const dx = clamp(pos.x - el.offsetWidth/2,rect.width-el.offsetWidth);
      const down = pos.y < el.offsetHeight+12;
      const dy = clamp(pos.y+(down?12:-el.offsetHeight-12),rect.height-el.offsetHeight);
      el.style.left = dx+'px';
      el.style.top = dy+'px';
      el.style.setProperty('--cfx-tail',clamp(pos.x-dx-6,el.offsetWidth-17)+'px');
      el.classList.toggle('cfx-down',down);
    }
  }
  function refresh() {
    if (destroyed) return;
    const current = ctx.getVideo();
    if (current !== video) {
      cancel();
      video?.removeEventListener('resize',layout);
      if (video) observer.unobserve(video);
      video = current;
      if (video) {observer.observe(video);video.addEventListener('resize',layout);}
      for (const item of bubbles.values()) item.stop();
    }
    gate.forgetAbsent(new Set(ctx.getParticipants().map(p=>p.id)));
    if (document.hidden || ctx.isInputCaptured?.()) cancel();
    row.classList.toggle('cfx-still',still());
    layer.classList.toggle('cfx-still',still());
    filterBtn.dataset.filter = filter;
    filterBtn.textContent = filterNames[filters.indexOf(filter)];
    filterBtn.setAttribute('aria-label','Filtro '+filterBtn.textContent+' · Clique para mudar');
    seatBtn.setAttribute('aria-pressed',String(seated));
    sayBtn.setAttribute('aria-pressed',String(!!(target || form)));
    drawSeats();
    layout();
  }
  observer = new ResizeObserver(layout);
  observer.observe(stage);
  motion.addEventListener('change',refresh);
  document.addEventListener('visibilitychange',refresh);
  document.addEventListener('keydown',onKey);
  refresh();
  return {
    refresh,
    sync() {refresh();}, // Efeitos efêmeros nunca são repetidos para quem chega.
    receive(peer,payload) {
      if (destroyed || !peer?.id || !ctx.getParticipants().some(p=>p.id===peer.id) ||
          !gate.allow(peer.id,payload)) return false;
      display(peer.id,payload);
      return true;
    },
    destroy() {
      destroyed = true;
      delete stage.dataset.seated;
      observer.disconnect();
      video?.removeEventListener('resize',layout);
      motion.removeEventListener('change',refresh);
      document.removeEventListener('visibilitychange',refresh);
      document.removeEventListener('keydown',onKey);
      for (const item of [...bubbles.values(), ...gestures.values()]) item.stop();
      cancel();
      audio?.close().catch(()=>{});
      row.remove();layer.remove();tools.remove();
    },
  };
}
