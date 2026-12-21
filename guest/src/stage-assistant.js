import { climateById } from './climates.js?v=161';
import { catalog } from '../assets/wardrobe/catalog.js?v=161';

// Os itens sugeridos só aparecem no texto. A receita de costura usa o
// vocabulário original da forja e nunca concede itens do guarda-roupa.
const scenes = [
  {
    id:'ramen', match:/\b(lamen|ramen|beco|macarrao)\b/,
    ids:['avental','sino','lamen'], detail:'O sininho avisa que o caldo ficou pronto.',
    recipe:['honey','overalls','lantern','none'],
    stage:['Soprei o caldo e apaguei o letreiro.', 'Você aí, segura a tigela que eu pego o ovo!'],
    shop:['O avental tem um bolso só para o hashi.', 'O sininho vem antes ou depois da sobremesa?'],
  },
  {
    id:'locadora', match:/\b(locadora|vhs|cinema|filmes?|pipoca)\b/,
    ids:['boina','filme','pipoca'], detail:'É a estreia do diretor mais fofo da sala.',
    recipe:['ocean','jacket','popcorn','headphones'],
    stage:['Rebobinei a fita. O vilão voltou!', 'Ei, o controle do vídeo está aí com você?'],
    shop:['Essa boina já dirigiu três curtas.', 'Experimente os óculos 3D. Cuidado com a pipoca!'],
  },
  {
    id:'expresso', match:/\b(expresso|trem|vagao|ferrovia)\b/,
    ids:['cartola','smoking','monoculo'], detail:'Bem a cara de um detetive no vagão-restaurante.',
    recipe:['mint','jacket','lantern','hood'],
    stage:['O trem apitou bem na hora do meu solo.', 'Você fica com a janela. Eu fico com o chá.'],
    shop:['A passagem cabe debaixo da cartola.', 'De smoking, até o vagão vira salão de baile.'],
  },
  {
    id:'abissal', match:/\b(abissal|abismo|mar|oceano|corais?|submarin[oa]|aquatic[oa])\b/,
    ids:['neon','cristal','colete'], detail:'O brilho azul parece luz de água-viva.',
    recipe:['ocean','overalls','star','hood'],
    stage:['Aprendi a falar bolha. Blub!', 'Respira aí por mim, aqui molha o algodão.'],
    shop:['Que tal cristais para combinar com o coral?', 'A viseira acende até no fundo do mar.'],
  },
  {
    id:'astral', match:/\b(observatorio|astral|espaco|cosmic[oa]|constelacoes|lunar|estrelas?)\b/,
    ids:['lunar','mago','aura'], detail:'A tiara vira uma lua no meio da constelação.',
    recipe:['violet','cape','star','crown'],
    stage:['A coruja deu nome a uma estrela. Piu.', 'Seu cursor passou bem na frente de Saturno!'],
    shop:['Bordei o céu no forro da capa.', 'A tiara da lua combina com qualquer fase.'],
  },
  {
    id:'yozakura', match:/\b(yozakura|sakura|cerejeiras?|templo|kimono)\b/,
    ids:['guirlanda','kimono','lua'], detail:'As luas de cristal destacam o rosa das pétalas.',
    recipe:['berry','scarf','heart','none'],
    stage:['Uma pétala pousou no meu nariz. Atchim!', 'Faz um pedido antes de o sino tocar de novo!'],
    shop:['Esse kimono é a primavera dobrada em quatro.', 'E se a gente trocasse as flores por luas?'],
  },
  {
    id:'estufa', match:/\b(estufa|vaga.lumes?|jardim|floresta|plantas?)\b/,
    ids:['colete','lenco','varinha'], detail:'Parece um guia de trilhas dos vaga-lumes.',
    recipe:['mint','overalls','wand','hood'],
    stage:['O cogumelo acendeu. Era meu banquinho.', 'Você piscou e os vaga-lumes responderam.'],
    shop:['Guardei uma folhinha no bolso do colete.', 'Olha a borboleta na ponta da varinha!'],
  },
  {
    id:'canyon', match:/\b(canion|canyon|acampamento|fogueira|camping|cowboy)\b/,
    ids:['cowboy','lenco','estrela'], detail:'Os brincos brilham como fagulhas da fogueira.',
    recipe:['honey','jacket','lantern','none'],
    stage:['A fogueira estalou no ritmo do violão.', 'Dá pra ver a estrela cadente daí?'],
    shop:['Esse lenço já deu a volta no cânion.', 'Prove o chapéu. Eu seguro o violão.'],
  },
  {
    id:'cafe', match:/\b(cafe|outono|vinil|cafeteria)\b/,
    ids:['boina','listras','cafe'], detail:'Prontinho para ouvir um disco na varanda.',
    recipe:['honey','sweater','heart','hood'],
    stage:['Meu biscoito mergulhou e não voltou.', 'Vira o disco pra mim? Minhas patas são curtas.'],
    shop:['Uma boina e um café, por favor!', 'As listras do cachecol imitam o sulco do vinil.'],
  },
  {
    id:'gamer', match:/\b(gamer|1999|arcade|fliperama|cartucho|videogame)\b/,
    ids:['fone','jaqueta','controle'], detail:'O controle de bolso entrega quem é o jogador dois.',
    recipe:['ocean','jacket','star','headphones'],
    stage:['Salvei a partida. Onde salvei o cartucho?', 'Você joga. Eu aperto o botão de pular.'],
    shop:['A jaqueta tem bolso para o controle.', 'Com esse fone até o bip de pausa vira música.'],
  },
  {
    id:'natal-classico', match:/\b(natal|natalin[oa]|neve|inverno)\b/,
    ids:['gorro','sueter','gola'], detail:'Dá até para esperar a primeira neve na janela.',
    recipe:['berry','sweater','heart','santa'],
    stage:['Meu gorro pegou neve. Guardei pra depois.', 'Você acendeu o pisca-pisca ou foi meu nariz?'],
    shop:['Essa gola é um abraço de lã.', 'A rena do suéter quer conhecer o gorro.'],
  },
  {
    id:'terror', match:/\b(terror|horror|sexta|assombrad[oa]|fantasma|bruxa|morcego)\b/,
    ids:['bruxa','morcego','abobora'], detail:'A abóbora faz companhia quando a luz pisca.',
    recipe:['violet','cape','lantern','witch'],
    stage:['Minha sombra saiu correndo sem mim!', 'Se você ouviu três batidas, era meu joelho.'],
    shop:['A aba do chapéu esconde um susto.', 'A abóbora só morde se você fizer cócegas.'],
  },
];

const normalize = s => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'');
const findScene = id => scenes.find(s => s.id === id);
const mentioned = text => scenes.find(s => s.match.test(text));

export function suggestPetLook(question, climate) {
  if (typeof question !== 'string' || question.length > 2000) return null;
  const q = normalize(question);
  if (!/\b(pets?|mascotes?|pelucias?|bichinh[oa]s?|coelhinh[oa]|gatinh[oa]|pinguim|raposa|morceguinho)\b/.test(q)
    || !/\b(looks?|visual|roupas?|acessorios?|vestir|figurino|traje|chapeu|oculos|cachecol|brincos?|clima|guarda.roupa)\b/.test(q)
    || !/\b(qual|quais|que|como|combina\w*|sug\w+|indic\w+|recomend\w+|mont\w+|escolh\w+|ideias?|quero|faz|faca|cri[ae]|vesti\w+)\b/.test(q)
    || /\b(nao|por que|porque|sumi\w+|desaparec\w+|desbloque\w+|compr\w+|prec[oa]|custa|erro|bug|onde|remov\w+)\b/.test(q)) return null;
  const scene = mentioned(q) ?? findScene(climate) ?? findScene('astral');
  const labels = scene.ids.map(id => catalog.find(item => item.id === id)?.label);
  if (labels.some(label => !label)) return null;
  const [first, second, third] = labels;
  const text = 'Eu escolheria **' + climateById(scene.id).title + '** com **' + first + '**, **' + second +
    '** e **' + third + '**. ' + scene.detail + '\nDá para provar as peças no Estúdio → Loja da Kami.';
  return {text, climate:scene.id, ids:[...scene.ids]};
}

// Mantém a forma, o tema, a semente e a etiqueta produzidos pela forja.
// Títulos sem pistas de cenário conservam a receita original, sem migração.
export function styleLocalPlushie(recipe, title) {
  const scene = mentioned(normalize(title));
  if (!scene) return recipe;
  const [palette, outfit, prop, hat] = scene.recipe;
  return {...recipe, palette, outfit, prop, hat:recipe.body === 'bunny' ? 'none' : hat,
    back:scene.id === 'astral' ? 'aura' : recipe.back, mask:'none'};
}

export function validStageLines(lines) {
  if (!lines || Object.keys(lines).length !== 2 ||
      !['stage','shop'].every(k => Object.hasOwn(lines,k) && Array.isArray(lines[k]) && lines[k].length === 2))
    return false;
  const words = [...lines.stage, ...lines.shop];
  return words.every(s => typeof s === 'string' && s && s === s.trim() && [...s].length <= 58 &&
    !/[\p{Cc}<>{}@#\u2028-\u202E\u2066-\u2069]|:\/\/|www\./iu.test(s)) &&
    new Set(words.map(s => s.toLowerCase())).size === 4;
}

export function isLocalStageLines(lines, climate) {
  const scene = findScene(climate) ?? findScene('astral');
  return ['stage','shop'].every(k => scene[k].every((s,i) => lines?.[k]?.[i] === s));
}

// Só chamado no Desktop após o opt-in. O palco continua animado com
// falas locais enquanto o daemon consulta o provedor já configurado.
export async function requestStageLines({climate, signal} = {}) {
  const scene = findScene(climate);
  const local = scene ?? findScene('astral');
  const fallback = {stage:[...local.stage], shop:[...local.shop]};
  const here = globalThis.location;
  if (!scene || signal?.aborted || here?.protocol !== 'http:' ||
      !['localhost','127.0.0.1'].includes(here.hostname) || here.pathname?.startsWith('/guest')) return fallback;
  try {
    const timeout = AbortSignal.timeout(4600);
    const stop = signal ? AbortSignal.any([timeout,signal]) : timeout;
    const res = await fetch('/api/kami-ai/stage-lines', {
      method:'POST', cache:'no-store', redirect:'error', signal:stop,
      headers:{'Content-Type':'application/json','X-Kami-Local':'1'},
      body:JSON.stringify({climate, online:true}),
    });
    if (res.status !== 200 || Number(res.headers.get('content-length')) > 1800) return fallback;
    const raw = await res.text();
    if (stop.aborted || raw.length > 1800) return fallback;
    const lines = JSON.parse(raw);
    return validStageLines(lines) ? lines : fallback;
  } catch { return fallback; }
}
