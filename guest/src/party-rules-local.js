import { clean,fold } from './party-rules.js?v=170';

const entries = [
  ['A Chegada','Arrival','space','Uma visita inesperada','O tempo dá voltas','Uma professora chamada Louise','Doze naves pousam na Terra','Aprender o idioma dos visitantes muda tudo'],
  ['O Iluminado','The Shining','mansion','As férias de inverno não vão bem','Um lugar enorme sem hóspedes','Um triciclo nos corredores','Um escritor precisa de silêncio','Um hotel chamado Overlook'],
  ['A Viagem de Chihiro','Spirited Away','castle','Um túnel separa os mundos','Os pais estão famintos','O nome é uma moeda preciosa','Uma casa de banhos para espíritos','A heroína também é chamada de Sen'],
  ['De Volta para o Futuro','Back to the Future','city','Há uma experiência no estacionamento','Um baile escolar ameaça o protagonista','Um relógio parado é importante','Um carro viaja pelo tempo','Marty precisa voltar a 1985'],
  ['O Estranho Mundo de Jack','The Nightmare Before Christmas','snow','Uma festa fora de época','Uma floresta com portas','Dois feriados se encontram','Um sequestro no Polo Norte','O rei das abóboras quer fazer presentes']
];
const quiz=[
  ['Qual técnica usa objetos movidos quadro a quadro?',['Stop motion','Foley','Rotoscopia','Montagem'],0,'Um pequeno movimento entre cada fotografia cria a ilusão de vida.'],
  ['Qual estúdio produziu A Viagem de Chihiro?',['Madhouse','Studio Ghibli','Toei','Bones'],1,'Hayao Miyazaki dirigiu o filme no Studio Ghibli.'],
  ['Qual destes gêneros costuma alternar exploração e batalhas com evolução de personagem?',['Corrida','Ritmo','RPG','Esportes'],2,'A sigla vem de role-playing game.'],
  ['Qual efeito depende de separar sons pelos canais esquerdo e direito?',['Estéreo','Sepia','Zoom','Fade visual'],0,'Dá para localizar até a pipoca que caiu do outro lado.'],
  ['Que unidade indica quantos quadros são exibidos a cada segundo?',['KB','FPS','dB','dpi'],1,'Frames per second, o termômetro da fluidez.']
];
const duo=[
  ['O último pedaço de pizza vai para quem?','Eu','Você','A gente divide','O mascote'],
  ['Uma noite livre pede qual destino?','Fliperama','Cinema','Acampamento','Sofá e cobertor'],
  ['A luz apagou na mansão. E agora?','Procurar velas','Gritar','Fingir que dormi','Investigar o porão'],
  ['Antes do último chefe, o que você faz?','Salvo três vezes','Entro correndo','Treino mais','Vou fazer pipoca'],
  ['Que poder resolveria a vida a dois?','Parar o tempo','Teletransporte','Ler pensamentos','Cozinhar num passe de mágica']
];
const draw=[['Castelo','Castle'],['Coelho','Bunny'],['Espaçonave','Spaceship'],['Pipoca','Popcorn'],['Fantasma','Ghost']];
const secret=[
  ['Fliperama','Fica mais animado com barulho'],['Parque de diversões','Uma fila pode valer a pena'],
  ['Sala de cinema','O silêncio aqui vale ouro'],['Casa mal-assombrada','Dá vontade de segurar na mão de alguém']
];
export function sceneFor(theme){
  const t=fold(theme);
  if(/terror|mansao|assombr|zumbi/.test(t))return 'mansion';
  if(/natal|neve/.test(t))return 'snow';
  if(/cyber|noir|cidade|anime|shonen/.test(t))return 'city';
  if(/galax|espac|cosm/.test(t))return 'space';
  if(/mediev|fantas/.test(t))return 'castle';
  return 'forest';
}
export const CLASSES=['Mago','Ladrão','Tank','Curandeiro'];
export const SKILLS=['Portal mágico','Passos silenciosos','Escudo coletivo','Cura em grupo'];
export function localPrompt(mode,theme,round) {
  const scene=sceneFor(theme), idx=round-1;
  const offset={mansion:1,castle:2,city:3,snow:4,space:0}[scene]??0;
  const pick=a=>a[(idx+offset)%a.length];
  switch(mode){
    case 'quiz':{
      const [question,options,answer,explanation]=pick(quiz);
      return {question,options,answer,explanation};
    }
    case 'sintonia':{
      const [question,...options]=pick(duo);
      return {question,options};
    }
    case 'gartic':{
      const [subject,alias]=pick(draw);
      return {subject,aliases:[alias]};
    }
    case 'infiltrado':{
      const [subject,clue]=pick(secret);
      return {subject,clue};
    }
    case 'tribunal':return {
      scene:'Em '+(theme||'um cinema flutuante')+', um aspirador gigante engoliu a saída. Como você resgata a turma em 30 segundos?',
      items:['uma meia falante','pipoca magnética','um guarda-chuva furado']
    };
    case 'rpg':return {
      scene:'Em '+(theme||'uma floresta encantada')+', o relógio travou à meia-noite. Uma porta escondida pede três fragmentos de tempo.',
      options:['Seguir o som dos sinos','Examinar as dobradiças','Conversar com a porta'],location:scene
    };
    case 'blefe':return scene==='mansion'?{
      title:'Pontypool',real:'Dentro de uma rádio, um locutor tenta entender uma epidemia transmitida por certas palavras.',
      fake:'Um zelador encontra uma piscina que devolve os reflexos de pessoas desaparecidas.'
    }:{
      title:'O Homem que Copiava',real:'Um operador de fotocopiadora em Porto Alegre procura dinheiro para comprar algo na loja de sua vizinha.',
      fake:'Um pintor de rua consegue copiar as lembranças de quem posa para ele.'
    };
    case 'guess':{
      const [title,alias,location,...hints]=pick(entries);
      return {title,location,aliases:[alias],hints};
    }
  }
}

export function localTurn(previous,answer,roll,round){
  const seed=[...answer].reduce((n,c)=>(n*31+c.codePointAt(0))>>>0,roll);
  const settings=[
    ['mansion','o salão dos espelhos'],['space','uma plataforma orbital'],['castle','a torre da ampulheta'],
    ['dungeon','um porão alagado'],['snow','a ponte congelada'],['forest','o jardim de raízes cantantes']
  ].filter(([key])=>key!==previous);
  const [location,destination]=settings[seed%settings.length];
  const scene=clean('“'+clean(answer,58)+'” '+(roll>=10?'abre uma passagem para ':'provoca uma queda em ')+destination+
    '. '+(round===3?'O último fragmento gira no alto. Como alcançá-lo?':'Uma sombra guarda o segundo fragmento. O que vocês fazem?'),220);
  return {location,scene,options:round===3?['Improvisar uma escada','Atrair o fragmento','Pedir ajuda às estrelas']:
    ['Negociar com a sombra','Atravessar pelos fundos','Criar uma distração']};
}
export function localJudge(plan,items){
  const words=new Set(fold(plan).split(' '));
  const found=items.filter(item=>fold(item).split(' ').some(w=>w.length>=4&&words.has(w))).length;
  if(!plan)return {score:0,comment:'O relógio venceu por nocaute.'};
  const score=Math.min(100,12+found*20+Math.min(28,words.size*2)+(/depois|enquanto|assim|entao/.test(fold(plan))?10:0));
  const comment=found>=2?'Até os objetos pediram autógrafo.':found?'A gambiarra recebeu o selo de coragem!':'A mochila ficou intacta. Já é uma vitória.';
  return {score,comment};
}
export function robotGuess(grid){
  const ink=[...grid].filter(c=>c!=='.').length;
  if(ink===0)return 'Um fantasma tímido';
  const colors=new Set([...grid].filter(c=>c!=='.')).size;
  if(colors>=5)return 'Uma festa de confete';
  if(ink>650)return 'Uma janela em noite de chuva';
  const indices=[...grid].map((c,i)=>c==='.'?null:i).filter(i=>i!==null);
  const xs=indices.map(i=>i%32),ys=indices.map(i=>Math.floor(i/32));
  const w=1+Math.max(...xs)-Math.min(...xs),h=1+Math.max(...ys)-Math.min(...ys);
  if(w>h*1.7)return 'Um submarino saindo de férias';
  if(h>w*1.7)return 'Uma girafa de cachecol';
  return ink>w*h*.6?'Um biscoito quadrado':'Um planeta com sono';
}
