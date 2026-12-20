// Moldes autorais do ateliê. Composição local em pixels, sem download por peça.
import { catalog } from '../assets/wardrobe/catalog.js?v=143';
import { colors, patterns } from '../assets/wardrobe/patterns.js?v=143';
import { renderWorld, validateWorld } from './kami_world_assets.js?v=143';
import { validatePlushie, renderPlushie } from './kami_plushie_forge.js?v=143';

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
function decode(key, variant='') {
  if (!items.has(key)) return null;
  if (variant && Object.hasOwn(patterns,key+variant)) key += variant;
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

function stamp(out, layer, x, y, scale=1, keep=null) {
  const w = Math.round(layer.w * scale);
  const h = Math.round(layer.h * scale);
  const src = new Uint32Array(layer.data.buffer);
  const dst = new Uint32Array(out.data.buffer);
  // Os moldes em tamanho final não precisam de mapa de reamostragem.
  const ix = w===layer.w ? null : new Uint16Array(w);
  if (ix) for (let i=0; i<w; i++) ix[i] = Math.floor((i+0.5)*layer.w/w);
  for (let j=Math.max(0,-y); j<Math.min(h,SIZE-y); j++) {
    const from = Math.floor((j+0.5)*layer.h/h)*layer.w;
    const to = (y+j)*SIZE + x;
    for (let i=Math.max(0,-x); i<Math.min(w,SIZE-x); i++) {
      const px = src[from+(ix ? ix[i] : i)];
      if (px && !(keep && dst[to+i] && keep(x+i,y+j))) dst[to+i] = px;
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
// Coordenadas no cartão 80×80, antes do deslocamento de animação.
// pin é a distância de cada presilha ao eixo do rosto. Acima de rim,
// orelhas e antenas passam à frente do chapéu. side deixa a testa livre.
const pets = {
  bunny:   { pin:14, hook:22, seat:29, rim:26, side:6, small:true },
  penguin: { pin:15, hook:34, seat:28 },
  cat:     { pin:16, hook:24, seat:28, rim:28, side:12 },
  fox:     { pin:16, hook:24, seat:28, rim:28, side:12 },
  bat:     { pin:17, hook:24, seat:28, rim:28, side:12 },
};

const rounded = { pin:20, hook:19, seat:25, rim:23, side:13 };
const pointed = { pin:21, hook:20, seat:26, rim:25, side:12 };
const smooth = { pin:20, hook:34, seat:24 };
const collection = {
  coelho: { pin:18, hook:15, seat:24, rim:18, side:5, small:true },
  rena: { pin:19, hook:16, seat:25, rim:21, side:9 },
  unicornio: { ...pointed, crest:5 },
  dragao: { ...pointed, rim:21, side:8 },
  axolote: { pin:25, hook:24, seat:22, rim:30, side:20, neck:51, wand:[21,6,45] },
  pixel: { pin:18, hook:17, seat:25, rim:22, side:12 },
  vampiro: { ...pointed, rim:21, side:0 },
  ieti: { ...rounded, rim:21, side:9 },
  gato: pointed, lince: pointed, 'raposa-neve': pointed, coruja: pointed,
  'urso-polar': rounded, panda: rounded, guaxinim: rounded,
  koala: { ...rounded, pin:22, hook:18 },
  capivara: rounded, biscoito: rounded,
  sapo: { pin:17, hook:19, seat:25, rim:21, side:6 },
  cogumelo: { pin:21, hook:28, seat:20, arc:10 },
  baleia: { ...smooth, pin:13, hook:18, seat:24, rim:18, crest:11, neck:51 },
  leao: { ...rounded, seat:23, arc:14, neck:50 },
  robo: { ...smooth, rim:20, crest:6 },
  aboborinha: { ...smooth, rim:19, crest:10 },
  fantasma:smooth, polvo:smooth,
  corvo: { ...smooth, neck:53 }, fenix: { ...smooth, neck:53 },
  arraia: { ...smooth, neck:50 }, aranha: { ...smooth, neck:50 },
};
const forged = {
  chibi:   { pin:20, hook:37, seat:28 },
  animal:  { pin:17, hook:23, seat:28, rim:24, side:9 },
  monster: { pin:16, hook:23, seat:28, rim:25, side:10 },
  robot:   { pin:21, hook:37, seat:28, rim:23, crest:4 },
  ghost:   { pin:19, hook:37, seat:28 },
  object:  { pin:17, hook:25, seat:28, rim:23, crest:15 },
  bunny:   { pin:21, hook:23, seat:29, rim:25, side:9 },
};

const petHand = {
  // [largura, borda esquerda, topo]. O cabo da varinha termina na pata.
  controle:[21,13,47], pipoca:[13,17,43], varinha:[20,10,32],
  abobora:[17,15,44], lamen:[18,13,43], cafe:[15,16,43],
};
const plushHand = {
  controle:[24,8,51], pipoca:[16,13,46], varinha:[23,4,39],
  abobora:[21,10,47], lamen:[23,8,46], cafe:[19,11,46],
};
const hatWidths = {
  gorro:36, bruxa:42, boina:27, lunar:28, coroa:27,
  cartola:29, bone:29, cowboy:42, guirlanda:36,
};

// O par tem dois ganchos independentes e um vão variável inclusive na vitrine.
function earrings(out, layer, pin, top) {
  const width = 7;
  const src = new Uint32Array(layer.data.buffer);
  const dst = new Uint32Array(out.data.buffer);
  for (const side of [-1,1]) {
    const from = side < 0 ? 0 : layer.w-width;
    const x = 40 + side*pin - 3;
    for (let j=0; j<layer.h; j++) {
      for (let i=0; i<width; i++) {
        const px = src[j*layer.w+from+i];
        if (px) dst[(top+j)*SIZE+x+i] = px;
      }
    }
  }
}

function hat(out, id, fit, pet, legacy, dy) {
  const headset = id === 'fone';
  const layer = decode(id,!pet && headset ? '-large' : '');
  let width = layer.w, top, x;
  if (headset) {
    top = fit.arc ?? (pet ? 21 : legacy ? 18 : 15);
    x = 40 - (width-1)/2;
  } else {
    // Uma peça menor entre as orelhas altas, com o pompom e a aba
    // deslocados para fora. A faixa de baixo sempre toca a coroa.
    const compact = fit.small && !['gorro','guirlanda','bruxa','cowboy'].includes(id);
    const narrow = !pet && fit.side && fit.side <= 13 && ['lunar','boina','bone'].includes(id);
    const factor = (pet || narrow ? 1 : 1.22) * (compact ? .73 : 1);
    width = Math.round(hatWidths[id]*factor);
    const h = Math.round(layer.h*width/layer.w);
    const end = fit.seat + (id==='guirlanda' ? 1 : 0);
    top = Math.max(1,end-h+1);
    x = Math.round(40+(layer.x-40)*width/layer.w);
  }
  const keep = fit.rim && ((px,py) => {
    const d = Math.abs(px-40);
    return py < fit.rim+dy && (d >= (fit.side ?? SIZE) || d <= (fit.crest ?? -1));
  });
  stamp(out,layer,x,top+dy,width/layer.w,keep);
}

function wear(out, slot, id, fit, pet, legacy, dy) {
  if (slot==='head') return hat(out,id,fit,pet,legacy,dy);
  if (slot==='ears') {
    if (pet?.species==='bunny' && pet.action==='sleeping') return earrings(out,decode(id),19,32+dy);
    const large = fit.pin >= 19;
    return earrings(out,decode(id,large ? '-large' : ''),fit.pin,fit.hook-1+dy);
  }
  if (slot==='face') {
    // Distâncias entre pupilas de 14, 16 ou 18 px, sem esticar as lentes.
    const compact = pet?.species==='bunny' && id==='mascara';
    const layer = decode(id,legacy ? '-forge' : !pet ? '-large' : compact ? '-bunny' : '');
    stamp(out,layer,layer.x,layer.y+dy);
    return;
  }
  const mirrored = legacy && slot==='neck' && Object.hasOwn(patterns,id+'-forge');
  const layer = decode(id,pet ? '-pet' : mirrored ? '-forge' : '');
  if (slot==='neck') {
    const neck = pet ? 45 : legacy ? 53 : fit.neck ?? 48;
    const scale = pet ? (id==='laco' ? 1 : .72) : legacy ? .85 : .92;
    const x = Math.round(40+(layer.x-40)*scale)+(mirrored ? 1 : 0);
    stamp(out,layer,x,neck+dy,scale);
  } else if (slot==='outfit') {
    const scale = pet ? (id==='mago' ? .72 : .77) : legacy ? .81 : 1;
    const x = 40-Math.floor(Math.round(layer.w*scale)/2);
    // O punho sai de dentro da manga. Não copiar um retângulo de fundo
    // ao redor da pata, que apagaria o tecido ou as asas.
    const paw = pet && ((px,py) => {
      const j=py-48-dy, d=Math.abs(px-40);
      return j>=0 && j<=5 && d>=(j===5?9:7) && d<=(j>=4?12:14);
    });
    stamp(out,layer,x,(pet ? 44 : legacy ? 54 : 49)+dy,scale,paw);
  } else if (id==='aura' || id==='asas') {
    const scale = pet ? (id==='asas' ? .78 : .93) : 1;
    const top = id==='aura' ? 4 : pet ? (pet.species==='bat' ? 26 : 29) : 35;
    stamp(out,layer,40-Math.floor(Math.round(layer.w*scale)/2),top+dy,scale);
  } else {
    const [width,x,y] = id==='varinha' && fit.wand ? fit.wand : (pet ? petHand : plushHand)[id];
    stamp(out,layer,x,y+dy+(legacy?4:0),width/layer.w);
  }
}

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
  const legacy = !plush && validatePlushie(subject.recipe);
  const pet = !plush && !legacy && !('recipe' in subject || 'plush' in subject);
  const recipe = pet ? petRecipe(subject, equipped) : null;
  if (pet ? !validateWorld(recipe) : !plush && !legacy) return out;
  const dy = pet ? bob[recipe.action][recipe.frame] : 0;

  const fit = pet ? pets[recipe.species] : legacy ? forged[subject.recipe.body] : collection[subject.plush];
  const place = slot => wear(out,slot,equipped[slot],fit,recipe,legacy,dy);
  let label;
  if (back) place('extra');
  if (plush) {
    const layer = decode(subject.plush,equipped.extra === 'asas' ? '-plain' : '');
    stamp(out,layer,layer.x,layer.y);
  } else if (legacy) {
    // A receita colecionada fica intacta. O provador substitui só peças conflitantes.
    const copy = {...subject.recipe, size:64};
    if (equipped.head) copy.hat = 'none';
    if (equipped.face) copy.mask = 'none';
    if (equipped.extra) copy[back ? 'back' : 'prop'] = 'none';
    // O molde tem 64 px, mas o eixo do rosto é x=30 e os olhos estão
    // em (22,28) e (38,28). Alinhar esses pontos com (32,40) e (48,40).
    label = renderPlushie(copy,{wardrobe:true});
    stamp(out,label,10,12);
  } else {
    stamp(out,basicPet(recipe,equipped,dy),17,15);
  }
  for (const slot of slots) if (equipped[slot] && (slot !== 'extra' || !back)) place(slot);
  // A etiqueta da sessão fica por cima da ponta do cachecol, inclusive com 3 iniciais.
  if (label && (equipped.neck || equipped.outfit)) {
    for (let y=49; y<60; y++) {
      const a = (y*label.w + 37)*4;
      out.data.set(label.data.subarray(a,a+16*4),((y+12)*SIZE+47)*4);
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
  let layer = decode(id,'-icon');
  const out = empty();
  if (layer) {
    // Juntar o par na miniatura torna cada brinco legível sem mudar sua âncora no pet.
    if (items.get(id)?.slot === 'ears') {
      const packed = empty();
      earrings(packed,layer,5,0);
      const pair = new Uint8ClampedArray(17*layer.h*4);
      for (let y=0; y<layer.h; y++) {
        const start = (y*SIZE+32)*4;
        pair.set(packed.data.subarray(start,start+17*4),y*17*4);
      }
      layer = {w:17,h:layer.h,data:pair};
    }
    const scale = 69 / Math.max(layer.w,layer.h);
    const x = Math.round((SIZE - layer.w*scale)/2);
    const y = Math.round((SIZE - layer.h*scale)/2);
    stamp(out,layer,x,y,scale);
  }
  return display(canvas,out);
}

