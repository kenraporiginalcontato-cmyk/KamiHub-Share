// Moldes autorais do ateliê. Composição local em pixels, sem download por peça.
import { catalog } from '../assets/wardrobe/catalog.js?v=132';
import { colors, patterns } from '../assets/wardrobe/patterns.js?v=132';
import { renderWorld, validateWorld } from './kami_world_assets.js?v=132';
import { validatePlushie, renderPlushie } from './kami_plushie_forge.js?v=132';

const items = new Map(catalog.map(item => [item.id, Object.freeze(item)]));
export const WEARABLES = Object.freeze(catalog.filter(item => item.slot !== 'plush'));
export const PLUSHIES = Object.freeze(catalog.filter(item => item.slot === 'plush'));

const SIZE = 80;
const slots = ['outfit', 'neck', 'head', 'face', 'ears', 'extra'];
const bob = {
  idle: [0,-1,-1,0], happy: [0,-1,-2,-1], eating: [0,1,0,1],
  sleeping: [1,1,0,0], scared: [0,-1,0,-1],
};
const cache = new Map();
const empty = () => ({w: SIZE, h: SIZE, data: new Uint8ClampedArray(SIZE * SIZE * 4)});

// Retângulos opacos com origem preservada. Cache limitado aos moldes do catálogo.
function decode(key, withoutWings=false) {
  if (!items.has(key)) return null;
  if (withoutWings && Object.hasOwn(patterns,key+'-plain')) key += '-plain';
  if (cache.has(key)) return cache.get(key);
  const [x, y, w, h, packed] = patterns[key];
  const raw = atob(packed);
  const data = new Uint8ClampedArray(w*h*4);
  let k = 0;
  for (let i=0; i<raw.length; i+=2) {
    const end = k + 4 * raw.charCodeAt(i);
    const color = colors[raw.charCodeAt(i+1)];
    while (k < end) {
      data.set(color, k);
      k += 4;
    }
  }
  const image = {x,y,w,h,data};
  cache.set(key,image);
  return image;
}

function stamp(out, layer, x, y, scaleX=1, scaleY=scaleX) {
  const w = Math.round(layer.w * scaleX);
  const h = Math.round(layer.h * scaleY);
  const src = new Uint32Array(layer.data.buffer);
  const dst = new Uint32Array(out.data.buffer);
  const ix = new Uint16Array(w);
  for (let i=0; i<w; i++) ix[i] = Math.floor((i+0.5)*layer.w/w);
  for (let j=Math.max(0,-y); j<Math.min(h,SIZE-y); j++) {
    const from = Math.floor((j+0.5)*layer.h/h)*layer.w;
    const to = (y+j)*SIZE + x;
    for (let i=Math.max(0,-x); i<Math.min(w,SIZE-x); i++) {
      const px = src[from+ix[i]];
      if (px) dst[to+i] = px;
    }
  }
}

function petRecipe(subject, equipped) {
  const {species='penguin', action='idle', frame=0, theme='natal'} = subject;
  let accessory = subject.gear ?? subject.accessory ?? 'none';
  const oldSlot = {bow:'neck', crown:'head', hat:'head', lantern:'extra'};
  if (!Object.hasOwn(oldSlot, accessory) || equipped[oldSlot[accessory]]) accessory = 'none';
  return {kind:'pet', species, action, frame, theme, accessory};
}

// O atlas da sala já trazia um cachecol desenhado no corpo dos cinco mascotes
// e um gorro no pinguim. Reconstrói apenas esses pixels, sem modificar o atlas
// usado no cinema. Mantém os quadros de reação e os itens da edição antiga.
const seamCache = new Map();
function basicPet(recipe, equipped, dy) {
  if (equipped.extra && recipe.theme === 'terror') recipe = {...recipe,theme:'natal'};
  const image = renderWorld(recipe);
  const rgba = new Uint32Array(image.data.buffer);
  const { species } = recipe;
  if (!seamCache.has(species)) {
    const original = renderWorld({kind:'pet',species});
    const src = new Uint32Array(original.data.buffer);
    const repair = [];
    const patch = (i,px) => {
      if (src[i] !== px) repair.push([i,src[i],px]);
    };
    const chest = src[36*48+21], edge = src[36*48+16];
    for (let y=32; y<=35; y++) {
      const margin = y<34 ? 15 : 16;
      const fur = src[y*48+12];
      for (let x=14; x<=32; x++) {
        const distance = Math.min(x,46-x);
        patch(y*48+x,distance<margin ? fur : distance===margin ? edge : chest);
      }
    }
    for (let y=36; y<=40; y++) {
      for (let x=26; x<=31; x++) patch(y*48+x,src[y*48+46-x]);
    }
    if (species==='penguin') {
      const plain = new Uint32Array(renderWorld({kind:'pet',species,theme:'terror'}).data.buffer);
      for (let i=0; i<48*16; i++) patch(i,plain[i]);
    }
    seamCache.set(species,repair);
  }
  for (const [i,old,replacement] of seamCache.get(species)) {
    const pos = i + dy*48;
    if (rgba[pos] === old) rgba[pos] = replacement;
  }
  return image;
}
// Pontos-chave do molde de 80 px. Os olhos ficam em (31,36) e (49,36).
// O mascote legado de 48 px tem tórax e olhos mais próximos que os de 64 px.
const petFit = {
  outfit: [.84,.73,-3], neck: [.86,.85,-3], ears: [.91,1,-1],
  head: [.92,1,2], face: [.82,1,0], extra: [.93,.93,-2],
};

export function renderLook(subject = {}, look = {}) {
  const out = empty();
  if (!subject || typeof subject !== 'object' || Array.isArray(subject)) return out;
  const equipped = {};
  for (const slot of slots) {
    const id = look && Object.hasOwn(look,slot) && look[slot];
    if (items.get(id)?.slot === slot) equipped[slot] = id;
  }
  const back = ['asas', 'aura'].includes(equipped.extra);
  const plush = items.get(subject.plush)?.slot === 'plush';
  const legacy = validatePlushie(subject.recipe);
  const pet = !plush && !legacy && !('recipe' in subject || 'plush' in subject);
  const recipe = pet && petRecipe(subject, equipped);
  if (pet ? !validateWorld(recipe) : !plush && !legacy) return out;
  const dy = pet ? bob[recipe.action][recipe.frame] : 0;

  function wear(slot) {
    const layer = decode(equipped[slot]);
    if (!layer) return;
    const [sx,sy,offset] = pet ? petFit[slot] : [1,1,0];
    const x = Math.round(40 + (layer.x-40)*sx);
    const y = Math.round(36 + (layer.y-36)*sy) + offset + dy;
    stamp(out,layer,x,y,sx,sy);
  }

  let label;
  if (back) wear('extra');
  if (plush) {
    const layer = decode(subject.plush,equipped.extra === 'asas');
    stamp(out,layer,layer.x,layer.y);
  } else if (legacy) {
    // A receita colecionada fica intacta. O provador substitui só peças conflitantes.
    const copy = {...subject.recipe, size:64};
    if (equipped.head) copy.hat = 'none';
    if (equipped.face) copy.mask = 'none';
    if (equipped.extra) copy[back ? 'back' : 'prop'] = 'none';
    label = renderPlushie(copy);
    stamp(out,label,10,8);
  } else {
    stamp(out,basicPet(recipe,equipped,dy),17,15);
  }
  for (const slot of slots) if (slot !== 'extra' || !back) wear(slot);
  // A etiqueta da sessão fica por cima da ponta do cachecol, inclusive com 3 iniciais.
  if (label && (equipped.neck || equipped.outfit)) {
    for (let y=49; y<60; y++) {
      const a = (y*label.w + 46)*4;
      out.data.set(label.data.subarray(a,a+16*4),((y+8)*SIZE+56)*4);
    }
  }
  return out;
}

function display(canvas, pixels) {
  if (canvas.width !== SIZE) canvas.width = SIZE;
  if (canvas.height !== SIZE) canvas.height = SIZE;
  if (canvas.style) canvas.style.imageRendering = 'pixelated';
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const frame = ctx.createImageData(SIZE,SIZE);
    frame.data.set(pixels.data);
    ctx.putImageData(frame,0,0);
  }
  return canvas;
}

export function drawLook(canvas, subject, look) {
  return display(canvas,renderLook(subject, look));
}

export function drawItem(canvas, id) {
  let layer = decode(id);
  const out = empty();
  if (layer) {
    // Juntar o par na miniatura torna cada brinco legível sem mudar sua âncora no pet.
    if (items.get(id)?.slot === 'ears') {
      const width = Math.ceil(layer.w/2 - 12);
      const pair = new Uint8ClampedArray(2*width*layer.h*4);
      for (let y=0; y<layer.h; y++) {
        const start = y*layer.w;
        const end = start+layer.w;
        pair.set(layer.data.subarray(start*4,(start+width)*4),y*2*width*4);
        pair.set(layer.data.subarray((end-width)*4,end*4),(y*2+1)*width*4);
      }
      layer = {w:width*2,h:layer.h,data:pair};
    }
    const scale = 69 / Math.max(layer.w,layer.h);
    const x = Math.round((SIZE - layer.w*scale)/2);
    const y = Math.round((SIZE - layer.h*scale)/2);
    stamp(out,layer,x,y,scale);
  }
  return display(canvas,out);
}

