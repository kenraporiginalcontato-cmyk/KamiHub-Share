// Catálogo compartilhado com o projetor Win32. A rede só leva o identificador.
export const laserNames = Object.freeze({
  coracao:'Coração', estrela:'Estrela', fantasma:'Fantasma', gato:'Gatinho',
  diamante:'Cristal', coroa:'Coroa', mira:'Mira', espada:'Espada',
  planeta:'Planeta', lua:'Lua', coelho:'Coelhinho', chama:'Chama',
  ponto:'Ponto simples', colecao:'Minha coleção'
});
export const validTip = tip => typeof tip === 'string' && Object.hasOwn(laserNames, tip);
const accents = {lilas:'Lilás',pessego:'Pêssego'};
const swatchLabel = key => accents[key] || key.charAt(0).toUpperCase()+key.slice(1);
let sprites;
const cache = new Map();

export function drawLaserArt(ctx,x,y,tip,hex) {
  if (!validTip(tip) || !sprites?.[tip] || !ctx.drawImage) return false;
  const key = tip + hex;
  let tile = cache.get(key);
  if (!tile) {
    const palette = {k:'#100e2b', w:'#fff', h:'#ffefbd', p:'#ff83ab', y:'#ffb932', r:'#643082', a:hex};
    tile = document.createElement('canvas');
    tile.width = tile.height = 15;
    const c = tile.getContext('2d');
    sprites[tip].forEach((row,j) => {
      for (let i=0;i<row.length;i++) {
        if (!palette[row[i]]) continue;
        c.fillStyle=palette[row[i]];
        c.fillRect(i,j,1,1);
      }
    });
    cache.set(key,tile);
  }
  ctx.save();
  ctx.imageSmoothingEnabled=false;
  ctx.drawImage(tile,Math.round(x)-15,Math.round(y)-15,30,30);
  ctx.restore();
  return true;
}

export function mountLaserPalette({colors,overlay,button,onColor}) {
  const make = (tag,parent,text='') => {
    const el = document.createElement(tag);
    el.textContent = text;
    parent.append(el);
    return el;
  };
  const css = make('link',document.head);
  css.rel='stylesheet';
  css.href=new URL('./laser-art.css?v=161',import.meta.url).href;
  let tip = 'colecao', color = 'amarelo';
  const store = 'kami.laser.v1';
  try {
    const saved=JSON.parse(localStorage.getItem(store));
    if (validTip(saved?.tip)) tip = saved.tip;
    if (typeof saved?.color === 'string' && Object.hasOwn(colors,saved.color)) color=saved.color;
  } catch {}
  const dialog = make('dialog',document.body);
  dialog.className='laser-palette';
  dialog.setAttribute('aria-label','Laser e desenho');
  const header=make('header',dialog);
  make('strong',header,'Laser e desenho');
  const close=make('button',header,'Fechar ×');
  close.onclick=()=>dialog.close();
  dialog.onclick=e=>{ if(e.target===dialog) {
    const r=dialog.getBoundingClientRect();
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom) dialog.close();
  }};
  const subtitle=make('div',dialog);
  const inks=make('div',dialog);
  inks.className='laser-inks';
  const options=[];
  for (const [id,hex] of Object.entries(colors)) {
    const b=make('button',inks);
    b.title=swatchLabel(id);
    b.setAttribute('aria-label',b.title);
    b.style.setProperty('--ink',hex);
    b.onclick=()=>selectColor(id);
    options.push([b,id]);
  }
  const caption=make('div',dialog);
  const tips=make('div',dialog);
  tips.className='laser-icons';
  for (const [id,label] of Object.entries(laserNames)) {
    const b=make('button',tips);
    b.title=label;
    b.setAttribute('aria-label',label);
    b.dataset.tip=id;
    if (id==='colecao'||id==='ponto') b.textContent=label;
    else {
      const canvas=make('canvas',b);
      canvas.width=canvas.height=32;
      canvas.setAttribute('aria-hidden','true');
    }
    b.onclick=()=>{tip=id;overlay.setTip(tip);refresh();};
  }
  function refresh() {
    const hex=colors[color];
    subtitle.textContent='Tinta  ·  '+swatchLabel(color);
    caption.textContent='Ponta do laser  ·  '+laserNames[tip];
    for (const [b,id] of options) b.setAttribute('aria-pressed',String(color===id));
    for (const b of tips.children) {
      b.setAttribute('aria-pressed',String(tip===b.dataset.tip));
      const ctx=b.firstElementChild?.getContext('2d');
      if (ctx) {
        ctx.clearRect(0,0,32,32);
        drawLaserArt(ctx,16,16,b.dataset.tip,hex);
      }
    }
    button.style.setProperty('--laser-color',hex);
    button.title='Escolher cor e ponta do laser · '+swatchLabel(color)+' · '+laserNames[tip];
    button.setAttribute('aria-label',button.title);
    try { localStorage.setItem(store,JSON.stringify({tip,color})); } catch {}
  }
  function selectColor(id) {
    if (!Object.hasOwn(colors,id)) return;
    color=id;
    onColor(id);
    refresh();
  }
  function open() {
    if (dialog.open) return;
    (document.fullscreenElement||document.body).append(dialog);
    dialog.showModal();
  }
  button.addEventListener('click',open);
  overlay.setTip(tip);
  selectColor(color);
  fetch(new URL('./laser-tips.json?v=161',import.meta.url)).then(r=>r.json()).then(data=>{
    sprites=data;
    refresh();
  }).catch(()=>{
    for (const b of tips.children) if (b.firstElementChild) b.textContent=b.title;
    caption.textContent='Arte indisponível · usando ponto de luz';
  });
  return {open,selectColor};
}
