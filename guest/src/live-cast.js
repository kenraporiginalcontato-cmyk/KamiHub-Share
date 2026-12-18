// Relógio do palco em milissegundos ativos. Sem data de parede, DOM ou rede.
import { companions, validLook } from './wardrobe-view.js?v=141';
import { stageRoster } from './wardrobe-store.js?v=141';
import { WEARABLES } from './wardrobe-art.js?v=141';
import { petLook } from './room-pet.js?v=141';

const extras = new Map(WEARABLES.map(item=>[item.id,item.label]));
export const MENU = ['ramen','popcorn','cake','cookie'];
// As duas metades de cada conversa têm falantes diferentes. A terceira linha é para o mascote sozinho.
export const SMALL_TALK = {
  ramen:['Quem pediu um lámen sem caldo?', 'Eu! Preciso voltar seco pra estante.', 'Esse lámen embaçou até a janela!'],
  locadora:['A fita voltou sem rebobinar!', 'Dá tempo de culpar o videocassete?', 'Separei um VHS pra nossa sessão.'],
  expresso:['Já passamos da nossa estação?', 'Só uma volta no mundo. Ainda dá tempo!', 'Uma passagem pro próximo cochilo, por favor.'],
  abissal:['Aquela água-viva piscou pra mim.', 'Pisca de volta. Pode ser código!', 'Lá fora até as águas-vivas têm luz de leitura.'],
  astral:['Achei uma estrela com o seu formato!', 'Marca no mapa antes que eu espirre.', 'Dá pra ver minha estante daqui!'],
  yozakura:['Peguei uma pétala no ar!', 'Faz um pedido antes que ela caia!', 'Tem uma pétala no meu chá. Vou guardar.'],
  estufa:['Posso levar um vaga-lume pra casa?', 'Pergunta se ele quer mudar de vaso.', 'Os vaga-lumes já acenderam as luzes.'],
  canyon:['Ouvi meu nome lá do outro lado…', 'Era o eco pedindo mais biscoito!', 'Será que o eco também sabe assobiar?'],
  cafe:['O disco está pulando de novo.', 'Ou será que a gente tá dançando?', 'Cheirinho de bolo e disco de vinil…'],
  gamer:['Salvou o jogo antes de desligar?', 'Eu achei que você tinha salvado!', 'É a minha vez no controle?'],
  'natal-classico':['Quem comeu os biscoitos do trenó?', 'Eu só fiz o controle de qualidade!', 'Esse presente tá miando ou é impressão minha?'],
  terror:['A porta rangeu. Foi você?!', 'Nem tenho chave… olha atrás da cortina!', 'Se o abajur piscar, me esconde na estante!'],
};

export function liveCast(profile,legacy=[]) {
  const inventory=profile.get('wardrobe');
  const shelf=profile.get('shelf'),gacha=profile.get('gacha');
  const {list,active}=companions(profile,inventory,shelf,gacha);
  const {targets}=stageRoster(profile,inventory,shelf,gacha);
  const byId=new Map(list.map(a=>[a.target,a]));
  const owned=new Set(inventory.owned);
  const roster=[];
  for(const target of new Set([active,...targets])){
    const entry=byId.get(target);
    if(!entry || (target!==active && target.startsWith('pet:')))continue;
    const saved=inventory.looks[target];
    const look=validLook(saved)?Object.fromEntries(Object.entries(saved).filter(([,id])=>owned.has(id))):{};
    const subject={...entry.subject};
    if(target===active)subject.gear=petLook(profile.get('pet'),false,legacy,look).accessory;
    roster.push({target,name:entry.name,subject,look});
  }
  return roster;
}

export function fourthWall(actor,user,index,elapsed) {
  const name=Array.from(String(user||'').replace(/[<>\p{Cc}\p{Cf}]/gu,'').trim()).slice(0,18).join('');
  const call=name?name+', ':'';
  const pieces=Object.values(actor.look).map(id=>extras.get(id)).filter(Boolean);
  const minutes=Math.floor(elapsed/60000);
  const comments=[
    call+'vai abrir o jogo ou a gente vai ficar de enfeite?',
    pieces.length?'E aí, '+(name||'chefia')+'? Mandou bem na escolha de “'+pieces[index%pieces.length]+'”!':'Tem um lugar pra mim no seu próximo jogo?',
    call+'se for girar a Gachapon, eu torço daqui!',
    minutes?'Já faz '+minutes+' min que eu tô ensaiando pra sua estreia!':'Dá pra me ver daí? Estou olhando pra você!',
  ];
  return comments[index%comments.length];
}
