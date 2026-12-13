// Contrato fechado da sala. Somente a projeção de um participante cruza o canal.
export const MODES = Object.freeze(['infiltrado','tribunal','rpg','telefone','blefe','guess','sintonia','quiz','gartic']);
export const LOCATIONS = Object.freeze(['castle','mansion','city','snow','forest','space','cinema','dungeon']);
const expressions = ['neutral','thinking','laughing','shocked','celebrating','dark'];
const phases = ['loading','intro','play','vote','result','end'];
const bad = /[\p{Cc}\p{Cs}<>\u202a-\u202e\u2066-\u2069]/u;
export const clean = (v,limit) => [...String(v??'').replace(/[\p{Cc}\p{Cs}<>\u202a-\u202e\u2066-\u2069]/gu,' ').trim()].slice(0,limit).join('').trim();
export const plain = (s,max,min=1) => typeof s==='string' && s.length<=2*max && (!min||s.trim()!=='') &&
  !bad.test(s) && [...s].length<=max;
export const int = (n,min,max) => Number.isSafeInteger(n)&&n>=min&&n<=max;
export const token = s => typeof s==='string' && /^[a-zA-Z0-9_-]{1,64}$/.test(s);
const bool = v => typeof v==='boolean';
const grid = v => typeof v==='string' && /^[.0-9a-f]{1024}$/.test(v);
const board = v => v==='' || grid(v);
export const exact = (v,fields) => !!v && Object.getPrototypeOf(v)===Object.prototype &&
  Object.keys(v).length===fields.length && fields.every(k=>Object.hasOwn(v,k));
export const arr = (v,min,max,fn) => Array.isArray(v) && int(v.length,min,max) && v.every(fn);
const texts = (v,min,max,limit) => arr(v,min,max,s=>plain(s,limit));
const different = a => new Set(a.map(fold)).size===a.length;

export function validPartyAction(a) {
  switch (a?.op) {
    case 'next':
    case 'submit':return exact(a,['op']);
    case 'pick':return exact(a,['op','index'])&&int(a.index,0,7);
    case 'text':return exact(a,['op','text'])&&plain(a.text,160);
    case 'draw':return exact(a,['op','grid'])&&grid(a.grid);
    default:return false;
  }
}

const fields='mode turn phase done theme round total remaining duration host me players winners prompt comment expression secret options disabled input canDraw canNext canSubmit grid feed album scene level die sync record'.split(' ');
const player = p => exact(p,['id','name','score','combo','hp','role','items','ready']) &&
  token(p.id)&&plain(p.name,24)&&int(p.score,0,9999)&&int(p.combo,0,10)&&int(p.hp,0,100)&&
  plain(p.role,36,0)&&texts(p.items,0,3,60)&&bool(p.ready);
const picture = p => exact(p,['author','text','grid'])&&plain(p.author,24)&&plain(p.text,220,0)&&board(p.grid);
export function validPartyView(v) {
  if(!exact(v,fields)||!MODES.includes(v.mode)||!int(v.turn,1,256)||
    !phases.includes(v.phase)||v.done!==(v.phase==='end')||!plain(v.theme,80,0)||
    !int(v.total,1,10)||!int(v.round,1,v.total)||!int(v.duration,0,120000)||!int(v.remaining,0,v.duration)||
    !bool(v.host)||!token(v.me)||!arr(v.players,2,4,player)||!arr(v.winners,0,4,token))return false;
  const ids=new Set(v.players.map(p=>p.id));
  return ids.size===v.players.length && ids.has(v.me) && v.host===(v.me===v.players[0].id) &&
    v.winners.every(id=>ids.has(id))&&new Set(v.winners).size===v.winners.length&&
    (v.done||!v.winners.length)&&plain(v.prompt,300,0)&&plain(v.comment,240,0)&&
    expressions.includes(v.expression)&&plain(v.secret,180,0)&&texts(v.options,0,8,160)&&
    arr(v.disabled,0,8,i=>int(i,0,v.options.length-1))&&plain(v.input,80,0)&&
    bool(v.canDraw)&&bool(v.canNext)&&(!v.canNext||v.host)&&bool(v.canSubmit)&&
    board(v.grid)&&texts(v.feed,0,12,240)&&arr(v.album,0,12,picture)&&
    (v.scene===''||LOCATIONS.includes(v.scene))&&int(v.level,1,5)&&int(v.die,0,20)&&
    int(v.sync,0,100)&&int(v.record,0,100);
}

export function validPrompt(mode,v) {
  const options=(n,max)=>texts(v.options,n,n,max)&&different(v.options);
  const aliases=()=>texts(v.aliases,0,5,80);
  switch(mode){
    case 'infiltrado':return exact(v,['subject','clue'])&&plain(v.subject,60)&&plain(v.clue,100)&&!containsTitle(v.clue,v.subject);
    case 'tribunal':return exact(v,['scene','items'])&&plain(v.scene,200)&&texts(v.items,3,3,60)&&different(v.items);
    case 'rpg':return exact(v,['scene','location','options'])&&plain(v.scene,220)&&LOCATIONS.includes(v.location)&&options(3,80);
    case 'blefe':return exact(v,['title','real','fake'])&&plain(v.title,80)&&plain(v.real,160)&&plain(v.fake,160)&&different([v.real,v.fake]);
    case 'guess':return exact(v,['title','location','aliases','hints'])&&plain(v.title,80)&&LOCATIONS.includes(v.location)&&aliases()&&
      texts(v.hints,5,5,100)&&different(v.hints)&&!v.hints.some(h=>containsTitle(h,v.title));
    case 'sintonia':return exact(v,['question','options'])&&plain(v.question,140)&&options(4,80);
    case 'quiz':return exact(v,['question','options','answer','explanation'])&&plain(v.question,140)&&options(4,80)&&int(v.answer,0,3)&&plain(v.explanation,160);
    case 'gartic':return exact(v,['subject','aliases'])&&plain(v.subject,50)&&aliases();
    default:return false;
  }
}

export function fold(s) {
  return String(s??'').normalize('NFD').toLowerCase().replace(/\p{M}+/gu,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
}
export function containsTitle(s,title){
  const t=fold(title);
  return !!t&&(' '+fold(s)+' ').includes(' '+t+' ');
}

const noise=new Set('a e o de da do dos das os as um uma the an of and to in on'.split(' '));
const words = s => fold(s).split(' ').filter(w=>!noise.has(w)&&w);
const pairs = [
  ['a viagem de chihiro','spirited away'],['o senhor dos aneis','the lord of the rings','lotr'],
  ['o castelo animado','howls moving castle'],['o chamado','the ring'],
  ['o exorcista','the exorcist'],['o iluminado','the shining'],
  ['a origem','inception'],['a chegada','arrival'],['o enigma de outro mundo','the thing'],
  ['o pesadelo antes do natal','o estranho mundo de jack','the nightmare before christmas'],
  ['o labirinto do fauno','pans labyrinth'],['de volta para o futuro','back to the future'],
  ['a casa monstro','monster house'],['castelo','castle','fortaleza'],['coelho','coelhinho','rabbit','bunny'],
  ['gato','gatinho','cat'],['cachorro','cao','dog'],['fantasma','assombracao','ghost'],
  ['espaconave','nave espacial','spaceship'],['lua','moon'],['pipoca','popcorn']
];
function edits(a,b) {
  let row=Array.from({length:b.length+1},(_,i)=>i);
  for(let i=0;i<a.length;i++){
    const next=[i+1];
    for(let j=0;j<b.length;j++) next[j+1]=Math.min(next[j]+1,row[j+1]+1,row[j]+Number(a[i]!==b[j]));
    row=next;
  }
  return row[b.length];
}
export function answerMatch(input,title,aliases=[]) {
  const key=fold(input), candidates=new Set([title,...aliases].map(fold).filter(Boolean));
  if(!key || key.length>180)return 'miss';
  for(const group of pairs)if(group.some(s=>candidates.has(s))) for(const s of group)candidates.add(s);
  if(candidates.has(key))return 'match';
  const guessed=words(key), a=guessed.join('');
  if(!a)return 'miss';
  let close=false;
  for(const candidate of candidates) {
    const expected=words(candidate), b=expected.join('');
    if(!b)continue;
    // Números importam em sequências. Um título sem o subtítulo pode bastar,
    // mas trocar o segundo filme pelo terceiro não dá ponto.
    const nextNumber = (candidate.match(/\d+/g)||[]).join(',');
    const numbersOK=(key.match(/\d+/g)||[]).join(',')===nextNumber;
    const common=guessed.filter(w=>expected.includes(w));
    if(numbersOK && (a===b || (a.length>=6&&common.length===guessed.length&&
      new Set(common).size===common.length&&a.length>=b.length*.58&&
      (guessed.length>1||a.length>=8))))return 'match';
    if(common.length||a.length>=3 && b.startsWith(a))close=true;
    const len=Math.max(a.length,b.length);
    if(Math.abs(a.length-b.length)>Math.ceil(len*.33))continue;
    const diff=edits(a,b);
    if(numbersOK && len>=5 && diff<=Math.max(1,Math.floor(len*.1)))return 'match';
    if(len>=3&&diff<=Math.max(1,Math.floor(len*.29)))close=true;
  }
  return close?'hot':'miss';
}
