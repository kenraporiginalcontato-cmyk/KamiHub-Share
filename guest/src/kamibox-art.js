// Palco KamiBox. A chamada pinta um quadro inteiro. O relógio pertence à sala.
import { renderKamiVoiceFrame } from './kami-voice-player.js?v=152';
import * as atlas from './kamibox-art-atlas.js?v=152';

const emotions = ['animada','rindo','chocada','desconfiada','aplaudindo','terror'];
const mouths = ['closed','half','open','wide'];
const digit = new Uint8Array(128);
for (let i=0; i<atlas.abc.length; ++i) digit[atlas.abc.charCodeAt(i)] = i;
const state = new WeakMap();
const frameOf = (n, mask) => Number.isSafeInteger(n) ? n & mask : 0;
const has = (dict,key) => typeof key === 'string' && Object.hasOwn(dict,key);
const rgb = hex => [parseInt(hex.slice(0,2),16), parseInt(hex.slice(2,4),16), parseInt(hex.slice(4,6),16), 255];

function paint(canvas, w, h, key, draw) {
  const last = state.get(canvas);
  if (last?.key === key && canvas.width === w && canvas.height === h) return canvas;
  const ctx = canvas?.getContext?.('2d');
  if (!ctx?.createImageData || !ctx.putImageData) return canvas;
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  const img = last?.w === w && last.h === h ? last.img : ctx.createImageData(w,h);
  img.data.fill(0);
  draw({w,h,data:img.data});
  ctx.putImageData(img,0,0);
  state.set(canvas,{key,img,w,h});
  return canvas;
}

// Pares cor/comprimento, índice 0 transparente. O palco e o vitral compartilham a paleta.
function stamp(out, [width,,code,swatches], x=0, y=0, colors=swatches.map(rgb)) {
  let pos = 0;
  for (let i=0; i<code.length; i+=2) {
    const color = colors[digit[code.charCodeAt(i)]-1];
    const end = pos+1+digit[code.charCodeAt(i+1)];
    if (color) {
      for (; pos<end; pos++) {
        const px = x+pos%width, py = y+Math.floor(pos/width);
        if (py>=0 && py<out.h && px>=0 && px<out.w) out.data.set(color,4*(py*out.w+px));
      }
    }
    pos = end;
  }
}

function rect(out, x, y, w, h, color) {
  for (let j=0;j<h;j++) {
    for (let i=0;i<w;i++) out.data.set(color,4*((y+j)*out.w+x+i));
  }
}

function glint(out, x, y, color) {
  rect(out,x-2,y,5,1,color);
  rect(out,x,y-2,1,5,color);
  rect(out,x,y,1,1,rgb('fff4dc'));
}

function illuminate(out, colors, hotel, frame) {
  const swing = [-16,-11,0,11,16,11,0,-11];
  for (let side=0;side<2;side++) {
    const offset = swing[(frame+side*2)%8];
    for (let y=35;y<136;y++) {
      const cx = 60+Math.floor((y-35)*(71+offset)/100);
      const radius = 4+Math.floor((y-35)*23/100);
      for (let x=cx-radius;x<=cx+radius;x++) {
        const intensity = hotel ? 1 : 1+Number(Math.abs(x-cx)*3<radius*2)+Number(y<64);
        const start = 4*(y*out.w+(side ? 319-x : x));
        for (let k=0;k<3;k++) {
          const base = out.data[start+k];
          out.data[start+k] = (base*(16-intensity)+colors[17][k]*intensity)>>4;
        }
      }
    }
    let x = side ? 319-(131+offset) : 131+offset;
    for (const [y,rx,ry,tone] of [[136,27,3,hotel?5:6],[135,21,2,hotel?4:5]]) {
      for (let j=-ry;j<=ry;j++) {
        const r = Math.round(rx*Math.sqrt(1-(j/ry)**2));
        rect(out,x-r,y+j,2*r+1,1,colors[tone]);
      }
    }
    x = 91+(frame%3)*12;
    if (side) x=319-x;
    const y = 77+(frame*11+side*7)%25;
    rect(out,x-1,y,3,1,colors[17]);
    rect(out,x,y-1,1,3,colors[17]);
    if (hotel) {
      x = side ? 207 : 113;
      if (frame===2+side*3) rect(out,x-6,82,13,2,colors[0]);
      for (const dx of [-12,-4,4,12]) rect(out,x+dx,88+Math.abs(dx)/2+((frame+dx/4)&1),1,1,colors[18]);
    }
  }
}

// No máximo um clima em memória. Após uma volta, os holofotes só copiam pixels.
let stage;
export function paintAuditorium(canvas, {climate,hotel=false,frame=0}={}) {
  const id = hotel ? 'terror' : has(atlas.colors,climate) ? climate : 'natal-classico';
  const n = frameOf(frame,7);
  return paint(canvas,320,180,'palco'+id+n,out => {
    if (stage?.id !== id) {
      const palette = atlas.colors[id].map(rgb);
      stamp(out,atlas.theater,0,0,palette);
      stamp(out,atlas.scenery[id],90,45,palette);
      stage = {id,palette,base:out.data.slice(),frames:[]};
    }
    if (stage.frames[n]) return out.data.set(stage.frames[n]);
    out.data.set(stage.base);
    illuminate(out,stage.palette,id==='terror',n);
    stage.frames[n] = out.data.slice();
  });
}

const faces = new Map();
export function paintPresenter(canvas, {emotion='animada',mouth=0,gesture='cartao',blink=false,hotel=false,frame=0}={}) {
  if (!emotions.includes(emotion)) emotion = 'animada';
  const lips = mouths.includes(mouth) ? mouths.indexOf(mouth) : Number.isInteger(mouth) && mouth>=0 && mouth<=3 ? mouth : 0;
  const item = has(atlas.items,gesture) ? gesture : 'repouso';
  const n = item==='repouso' ? 0 : frameOf(frame,3);
  const face = emotion+lips;
  return paint(canvas,80,80,'kami'+face+item+Number(!!blink)+Number(!!hotel)+n,out => {
    if (!faces.has(face)) faces.set(face,renderKamiVoiceFrame(emotion,lips));
    const {data,w,h} = faces.get(face);
    for (let y=0;y<h;y++) out.data.set(data.subarray(y*w*4,(y+1)*w*4),4*(y*out.w+16));
    if (blink) stamp(out,atlas.blink,16,0);
    if (item!=='repouso') stamp(out,atlas.items[item],52,16-[0,2,3,1][n]);
    stamp(out,atlas.podium[hotel ? 1 : 0]);
  });
}

export function paintDesk(canvas,{ready=false,leader=false,color='#7ae8ff',score=0,frame=0,entry=false}={}) {
  const tint = typeof color==='string' && /^#[\da-f]{6}$/i.test(color) ? color.slice(1) : '7ae8ff';
  const points = score===null ? '' : String(Number.isSafeInteger(score) ? Math.max(-99999,Math.min(1e9,score)) : 0);
  const id = (ready ? 2 : 0)+(leader ? 1 : 0);
  const n = leader || entry ? frameOf(frame,3) : 0;
  return paint(canvas,80,40,'mesa'+id+tint+points+'/'+n+Number(!!entry),out => {
    const dy = entry ? [-1,2,1,0][n] : 0;
    const base = atlas.desks[id];
    stamp(out,base,0,dy,base[3].map(s => rgb(s===atlas.player ? tint : s)));
    const [r,g,b] = rgb(tint);
    const inkColor = leader ? 'fff0a0' : 2*r+7*g+b<1280 ? 'a1dbff' : tint;
    const scale = points.length<=6 ? 2 : 1;
    for (const [y,ink] of [[21,rgb('274265')],[20,rgb(inkColor)]]) {
      for (let i=0;i<points.length;i++) {
        const x = 41+(4*i-2*points.length)*scale;
        const rows = atlas.digits[points[i]];
        for (let j=0;j<5;j++) for (let k=0;k<3;k++) {
          if (rows[j] & (4>>k)) rect(out,x+scale*k,y+dy+2*j,scale,2,ink);
        }
      }
    }
    if (leader || entry) {
      glint(out,[21,28,38,49][n],10+dy,rgb('ffd23c'));
      glint(out,77,n%2 ? 8 : 21,rgb('7ae8ff'));
    }
  });
}

export function paintProp(canvas,id) {
  if (!has(atlas.props,id)) throw new RangeError('Objeto desconhecido do Palco KamiBox.');
  const prop = atlas.props[id];
  return paint(canvas,prop[0],prop[1],'objeto'+id,out => stamp(out,prop));
}

// Índices de tinta do controle kamibox-v1. Zero é o papel, inclusive no prêmio.
export const BOX_INKS = Object.freeze([
  '#fff8e8','#191326','#7d3441','#ea4258','#ff863c','#ffda54','#81d44c','#198a63',
  '#42d4de','#4c7de8','#493a99','#a05bd5','#f589b7','#ffc28e','#a75d38','#81748c',
]);
export const validBoxGrid = grid => typeof grid==='string' && /^[\da-f]{1024}$/i.test(grid);

export function boxDrawingCanvas(grid) {
  if (!validBoxGrid(grid)) throw new TypeError('Desenho inválido da KamiBox.');
  const c=document.createElement('canvas');
  c.width=c.height=32;
  const ctx=c.getContext('2d');
  for (let i=0;i<1024;i++) {
    ctx.fillStyle=BOX_INKS[parseInt(grid[i],16)];
    ctx.fillRect(i%32,i>>5,1,1);
  }
  return c;
}

// A moldura de 96 px tem uma janela de 40 px na camiseta e 48 px no VHS.
// A 4×, cada pixel enviado ocupa exatamente 5×5 ou 6×6, sem interpolação.
export function boxWorkCanvas({style,grid}) {
  if (!['shirt','vhs'].includes(style)) throw new TypeError('Moldura inválida da KamiBox.');
  const vhs=style==='vhs', c=document.createElement('canvas');
  c.width=c.height=384;
  const ctx=c.getContext('2d');
  ctx.imageSmoothingEnabled=false;
  const frame=paintProp(document.createElement('canvas'),vhs?'vhs':'camiseta');
  ctx.drawImage(frame,0,0,384,384);
  ctx.drawImage(boxDrawingCanvas(grid),...(vhs?[92,88,192,192]:[112,108,160,160]));
  return c;
}
