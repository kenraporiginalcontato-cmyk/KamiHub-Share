// Relógio do palco em milissegundos ativos. Sem data de parede, DOM ou rede.
import { companions, validLook } from './wardrobe-view.js?v=130';
import { WEARABLES } from './wardrobe-art.js?v=130';
import { petLook } from './room-pet.js?v=130';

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
  const {list,active}=companions(profile,inventory);
  const byId=new Map(list.map(a=>[a.target,a]));
  const owned=new Set(inventory.owned);
  const roster=[];
  for(const target of new Set([active,...inventory.stage.slice(0,6)])){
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

// Na faixa sob o card, uma única fila. Em retrato, fileiras desencontradas
// preservam o tamanho de toque e o rosto de cada personagem.
export function blocking(width,height,count,expanded,freeHeight=height) {
  if (!count||width<1||height<1)return [];
  const narrow=width<height*.9;
  const rows=!expanded||count<=3?1:narrow&&count>=6?3:2;
  const cols=Math.ceil(count/rows);
  const edge=expanded?0.04:0.145;
  const space=width*(1-2*edge);
  const size=Math.floor(Math.min(expanded?194:100,space/Math.max(cols,expanded?2:4)*1.04,
    expanded?height*(rows===3?.195:rows===2?.29:.38):freeHeight*.89));
  return Array.from({length:count},(_,i)=>{
    const row=Math.floor(i/cols),n=Math.min(cols,count-row*cols);
    const gap=space/n;
    const scale=expanded?1-.08*(rows-row-1):1;
    const dim=Math.max(1,Math.floor(size*scale));
    return {size:dim,row,x:edge*width+gap*(i%cols+.5),
      y:height*(expanded?.964-(rows-1-row)*(rows===3?.17:.249):.99),
      reach:Math.max(0,(gap-dim*.79)/2)};
  });
}
export const BEAT=5700;
const moves=['walk','seat','eat','nap','walk','eat','look','seat'];
export function performanceAt(elapsed,index,count,climate,still=false) {
  const beat=Math.floor(elapsed/BEAT),progress=(elapsed%BEAT)/BEAT;
  const number=Math.floor(beat/6);
  const lead=number%count,second=(lead+1)%count;
  const exchange=beat%6===1, fourth=beat%6===3;
  const speaker=exchange?(progress<.5?lead:second):fourth?(lead+2)%count:-1;
  let action=moves[(index+beat)%moves.length],speech='';
  if(count===1)action=['walk','talk','eat','front','seat','nap'][beat%6];
  if(exchange && (index===lead||index===second)) {
    action=climate==='terror'?'scared':speaker===index?'talk':'listen';
    if(speaker===index)speech=(SMALL_TALK[climate]||SMALL_TALK.ramen)[count===1?2:index===lead?0:1];
  }else if(fourth && speaker===index)action='front';
  else if(climate==='terror' && (index+beat)%6===0 && index!==0)action='scared';
  if(still){action=index%3===1?'seat':'look';speech='';}
  const food=({ramen:0,locadora:1,cafe:2,'natal-classico':3})[climate]??3;
  return {action,speech,speaker,lead,second,number,progress,
    food:MENU[(food+number+Math.floor(index/4))%4],chair:(index+number)%2===1};
}
