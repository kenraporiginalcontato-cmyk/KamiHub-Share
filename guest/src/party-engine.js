import { MODES, arr, plain, clean, exact, int, token, validPartyAction, validPrompt, answerMatch, containsTitle, fold } from './party-rules.js?v=162';
import { CLASSES, SKILLS, localPrompt, localTurn, localJudge, sceneFor, robotGuess } from './party-rules-local.js?v=162';
import { kamiPhrase,kamiSketch } from './party-rules-phone.js?v=162';
export { MODES, validPartyAction, validPartyView, answerMatch } from './party-rules.js?v=162';

const emptyGrid='.'.repeat(1024);
const chars=s=>[...s];
const blank=()=>({prompt:'',comment:'',secret:'',expression:'neutral',input:'',options:[],disabled:[],canDraw:false,canNext:false,canSubmit:false,grid:''});
const picture=(p,text,grid='')=>({author:p.name,text:clean(text,220),grid});
const goodResult=r=>exact(r,['score','comment'])&&int(r.score,0,100)&&plain(r.comment,120);
const idOrder=(players,id)=>players.findIndex(p=>p.id===id);
const nextOf=(i,n)=>((i+1)%n);
const numberOf={infiltrado:2,tribunal:1,rpg:3,telefone:3,blefe:1,guess:1,sintonia:3,quiz:3};
const timedModes=['intro','play','vote'];

export function createParty({players:roster,mode,theme='',aiPlayer=false,request,changed=()=>{},random=Math.random,now=Date.now}){
  if(!MODES.includes(mode)||!arr(roster,2,4,p=>p&&token(p.id)&&plain(p.name,24))||
    new Set(roster.map(p=>p.id)).size!==roster.length||(mode==='infiltrado'&&roster.length<3)||
    (mode==='sintonia'&&roster.length===3)) throw Error('Confira os participantes desta modalidade.');
  theme=clean(theme,80);
  const players=roster.map(({id,name})=>({id,name:clean(name,24),score:0,combo:0,hp:100,role:'',items:[]}));
  const count=players.length, total=numberOf[mode]||count;
  const kamiJoins=mode==='telefone'&&aiPlayer&&count<4;
  const rnd=n=>Math.max(0,Math.min(n-1,Math.floor(random()*n)));
  const infiltrator=mode==='infiltrado'?rnd(count):-1;
  const guest=i=>players[i].name;
  let alive=true,started=false,round=1,phase='loading',turn=0,duration=0,deadline=0;
  let level=1,scene='',sync=0,die=0,comment='',prompt='',expression='neutral',task=null;
  let board=emptyGrid, answer=new Map(), notes=new Map(), album=[],feed=[],winners=[],tickets=0;
  let lastRoll='',pairs=0,matched=0,drawer=-1,votes=[],known=[],chains=[];
  const cooldowns=new Map(), pending=new Map(), advantages=new Set(), classes=new Map();
  const notify=()=>{if(alive)changed()};
  const elapsed=()=>duration?Math.max(0,Math.min(duration,Math.ceil(deadline-now()))):0;
  const add=(...entries)=>{feed.push(...entries.map(s=>clean(s,240)).filter(Boolean));feed=feed.slice(-12)};
  function transition(kind,seconds=0) {
    phase=kind;
    turn++;
    duration=seconds*1000;
    deadline=now()+duration;
    notes.clear();answer.clear();pending.clear();cooldowns.clear();
  }
  function load(label='A Kami prepara a rodada…'){
    transition('loading');expression='thinking';prompt=label;comment='';
    notify();
  }
  async function ask(taskName,context='',grid='',subject=theme){
    if(!alive||!request)return null;
    try {
      const r=await request({mode,task:taskName,theme:clean(subject,80),round,context:clean(context,1200),grid});
      if(!alive||!r||r.source==='local'&&taskName==='match')return null;
      return r.result??null;
    }catch{return null}
  }
  function result(label,line,final=false,mood='celebrating',champions=null) {
    transition(final?'end':'result');
    prompt=clean(label,300);comment=clean(line,240);expression=mood;
    if(final) {
      const best=Math.max(...players.map(p=>p.score));
      winners=champions??players.filter(p=>p.score===best&&best>0).map(p=>p.id);
    }
    notify();
  }
  function record(a,text,grid='') {
    album.push(picture(a,text,grid));
    if(album.length>12)album.shift();
  }
  function launch(kind,seconds,title,sub='',mood='neutral'){
    transition(kind,seconds);
    prompt=clean(title,300);comment=clean(sub,240);expression=mood;
    notify();
  }
  function newRound(){
    level=1;board=emptyGrid;
    switch(mode){
      case 'infiltrado':
        launch('play',35,round===1?'Dê uma pista sem dizer o tema.':'Faça uma pergunta suspeita ou responda com outra pista.',
          'Guarde sua carta. Quem está improvisando?',round===1?'thinking':'dark');break;
      case 'tribunal':
        scene=sceneFor(theme);
        feed=task.items.map(item=>'Na mochila · '+item);
        launch('play',30,task.scene,'O relógio está correndo. Use os objetos no plano!','shocked');break;
      case 'rpg':
        scene=task.location;
        if(!classes.size)launch('intro',35,'Escolha sua classe e a habilidade especial.','Uma habilidade por aventureiro em cada jornada.');
        else launch('play',45,task.scene,lastRoll||'Escolham uma ação ou inventem uma saída.');
        break;
      case 'telefone':
        if(round===1)launch('play',40,'Escreva uma frase secreta para outra pessoa ilustrar.','O que pode dar errado?','laughing');
        else if(round===2)launch('play',80,'Desenhe a frase da sua carta em 32 × 32.','A frase só aparece na sua tela.');
        else launch('play',40,'O que você vê no desenho?','Recrie a frase com suas palavras.','thinking');
        break;
      case 'blefe':
        scene='cinema';
        launch('play',25,'Invente uma sinopse falsa para “'+task.title+'”.','Depois, tente descobrir a verdadeira.');break;
      case 'guess':
        scene=task.location;
        launch('play',60,'Qual é a obra por trás do cenário?','Quanto mais cedo descobrir, mais pontos!', 'thinking');break;
      case 'sintonia':
      case 'quiz':
        feed=[];
        launch('play',mode==='quiz'?20:25,task.question,mode==='quiz'?'Acerte em sequência para aumentar o combo.':
          count===4?'Duplas · '+guest(0)+' e '+guest(1)+' / '+guest(2)+' e '+guest(3):'Escolham em segredo. Eu revelo junto!');break;
      case 'gartic':
        drawer=round-1;feed=[];
        launch('play',75,guest(drawer)+' está desenhando.','Sem escrever a palavra! O pessoal pode chutar ao vivo.');break;
    }
  }
  async function prepare(){
    load();
    const tag=turn;
    const v=mode==='telefone'?null:await ask('setup');
    if(!alive||turn!==tag)return;
    if(mode!=='telefone'){
      task=validPrompt(mode,v)?v:localPrompt(mode,theme,round);
      const key=t=>fold(t.question||t.subject||t.title||t.scene);
      if(known.includes(key(task))) {
        for(let x=1;x<=5;x++) {
          const alt=localPrompt(mode,theme,round+x-1);
          if(!known.includes(key(alt))){task=alt;break}
        }
      }
      known.push(key(task));
    }
    newRound();
  }
  async function start(){
    if(!alive||started)return false;
    started=true;
    await prepare();return alive;
  }
  function hint(){
    if(mode==='guess')return task.hints.slice(0,level);
    if(mode!=='gartic')return [];
    const word=chars(task.subject);
    let n=Math.min(Math.max(0,word.filter(c=>c!==' ').length-1),level-1);
    return ['Dica · '+word.map((c,i)=>c===' '?' / ':i%2===0&&n-->0?c:'_').join(' ')];
  }
  function chainOf(i){
    const n=chains.length||count;
    return (i-round+1+n)%n;
  }
  function controls(i) {
    const v=blank(),ready=answer.has(i),host=i===0;
    if(phase==='result'){v.canNext=host;return v}
    if(!timedModes.includes(phase))return v;
    const filled=answer.size>0;
    v.canNext=host&&(filled||mode==='guess'||mode==='gartic');
    if(mode==='infiltrado'){
      v.secret=i===infiltrator?'Infiltrado · '+task.clue:'Inocente · '+task.subject;
      if(!ready&&phase==='vote'){v.options=players.map(p=>p.name);v.disabled=[i]}
      else if(!ready)v.input='Sua pista secreta';
    }else if(mode==='gartic'){
      v.grid=board;
      if(i===drawer){v.secret='Desenhe · '+task.subject;v.canDraw=v.canSubmit=!ready}
      else if(!ready)v.input='Seu palpite';
    }else if(mode==='telefone'){
      const c=chains[chainOf(i)];
      if(round===2){
        v.secret=c.text;v.grid=c.grid;v.canDraw=v.canSubmit=!ready;
      } else if(round===3){v.grid=c.grid;if(!ready)v.input='O que parece ser?'}
      else if(!ready)v.input='Uma frase divertida';
    }else if(!ready) {
      if(mode==='rpg'){
        if(phase==='intro')v.options=CLASSES.map((s,x)=>s+' · '+SKILLS[x]);
        else {
          v.options=[...task.options];
          if(!advantages.has(i))v.options.push('Habilidade · '+SKILLS[classes.get(i)]);
          v.input='Ou descreva outra ação';
        }
      }else if(mode==='guess')v.input='Adivinhe o título';
      else if(mode==='tribunal')v.input='Seu plano de sobrevivência';
      else if(mode==='blefe'){
        if(phase==='vote'){
          v.options=votes.map(x=>x.text);
          v.disabled=votes.flatMap((x,j)=>x.owner===i?[j]:[]);
        }else v.input='A sua sinopse falsa';
      }else v.options=task.options.slice();
    }
    return v;
  }
  function view(peerId){
    const i=idOrder(players,peerId);
    if(!alive||!started||i<0)return null;
    const c=controls(i);
    let lines=feed;
    if(phase==='play'&&(mode==='guess'||mode==='gartic')){
      const hints=hint();
      lines=[...hints,...feed.slice(-(12-hints.length))];
    }
    return {
      ...c,mode,turn,phase,done:phase==='end',theme,round,total,remaining:elapsed(),duration,
      host:i===0,me:peerId,
      players:players.map((p,j)=>({...p,items:p.items.slice(),ready:answer.has(j)})),
      winners:winners.slice(),prompt,comment:notes.get(i)||comment,expression,
      feed:lines.slice(),album:album.map(p=>({...p})),scene,level,die,sync,record:0
    };
  }
  function finishGuess(){
    const isSketch=mode==='gartic';
    if(!isSketch)level=5;
    const correct=[...answer.keys()].filter(i=>i!==drawer);
    const label=isSketch?task.subject:task.title;
    if(isSketch){
      record(players[drawer],label,board);
      if(correct.length)players[drawer].score+=2;
    }
    const line=correct.length?'Acertou · '+correct.map(guest).join(', '):'A Kami ganhou essa por um pixel.';
    const end=round>=total;
    result('A resposta era “'+label+'”.',line,end,correct.length?'celebrating':'laughing');
  }
  function feedback(i,text,status){
    if(answer.has(i)||phase!=='play')return;
    if(status==='match'){
      const n=6-level;
      answer.set(i,text);players[i].score+=n;
      notes.set(i,'Acertou! +'+n+' pontos. Segure o segredo.');
      add(guest(i)+' acertou!');
      expression='celebrating';
      if(players.every((_,j)=>j===drawer||answer.has(j)))return finishGuess();
    } else {
      const hot=status==='hot';
      notes.set(i,hot?'🔥 Quente! Quase lá!':'Tente mais uma vez.');
      if(mode==='gartic')add(guest(i)+' · '+clean(text,160)+(hot?' · Quente!':''));
    }
    notify();
  }
  function guess(i,text){
    const title=mode==='guess'?task.title:task.subject;
    const score=answerMatch(text,title,task.aliases);
    const current=++tickets;
    pending.set(i,current);
    feedback(i,text,score);
    if(mode!=='guess'||score==='match'||!request||!alive||!plain(text,160)||!fold(text))return;
    // Não bloqueia os outros participantes durante o julgamento de um palpite.
    const tag=turn;
    const last=cooldowns.get('match'+i);
    if(last!=null&&now()-last<2000)return;
    cooldowns.set('match'+i,now());
    ask('match',JSON.stringify([title,text])).then(v=>{
      if(!alive||turn!==tag||pending.get(i)!==current||!elapsed()||!exact(v,['match','hot'])||
         typeof v.match!=='boolean'||typeof v.hot!=='boolean')return;
      if(v.match||v.hot)feedback(i,text,v.match?'match':'hot');
    });
  }
  function filmVote(){
    votes=[{text:task.real,owner:-1}];
    const used=new Set([fold(task.real)]);
    for(const [id,text] of answer){
      if(used.has(fold(text)))continue;
      votes.push({owner:id,text});used.add(fold(text));
    }
    if(count===2||votes.length<2){
      const text=used.has(fold(task.fake))?'Um projetor prevê o dia seguinte e troca o destino da plateia.':task.fake;
      votes.push({owner:-2,text});
    }
    for(let i=votes.length-1;i>0;i--){
      const j=rnd(i+1);[votes[i],votes[j]]=[votes[j],votes[i]];
    }
    launch('vote',25,'Qual é a sinopse verdadeira de “'+task.title+'”?','Seu próprio blefe fica fora do voto.','thinking');
  }
  function finishFilmVote(){
    const stats=votes.map(()=>0);
    for(const [i,k] of answer) {
      stats[k]++;
      if(votes[k].owner===-1)players[i].score+=3;
      else if(votes[k].owner>=0)players[votes[k].owner].score+=2;
    }
    votes.forEach(({owner,text},i)=>add((owner===-1?'Verdade':owner===-2?'Kami':guest(owner))+' · '+stats[i]+' voto(s) · '+text));
    result(task.real,'+3 por acertar e +2 por voto no seu blefe. A pipoca era de verdade!',true,'laughing');
  }
  function clues(){
    const row=players.map((p,i)=>answer.get(i)||'Passou');
    for(const [i,s] of row.entries()){
      add(guest(i)+' · '+s);
      known[i]=clean((round===1?'':known[i]+' / ')+s,160);
    }
    if(round===1){round++;newRound();return}
    launch('vote',25,'Quem não sabia o tema?','Pense bem antes de votar. A urna é secreta.','dark');
  }
  async function judgeSpy(){
    const tally=players.map(()=>0);
    for(const i of answer.values())tally[i]++;
    const best=Math.max(...tally), caught=tally[infiltrator]===best && tally.filter(x=>x===best).length===1;
    const winners=players.filter((_,i)=>(i!==infiltrator)===caught);
    winners.forEach(p=>p.score+=3);
    load('A Kami vai arriscar o palpite dela…');
    const v=await ask('judge',JSON.stringify(known.slice(0,count)),'',task.subject);
    if(!alive)return;
    const ok=exact(v,['index','comment'])&&int(v.index,0,count-1)&&plain(v.comment,120);
    const least=known.slice(0,count).reduce((j,s,i)=>s.length<known[j].length?i:j,0);
    const guessed=ok?v.index:least;
    add(...players.map((p,i)=>p.name+' · '+tally[i]+' voto(s)'));
    result((caught?'O grupo desmascarou ':'Escapou sem deixar rastros! ')+guest(infiltrator)+' · Tema “'+task.subject+'”.',
      'Meu palpite foi '+guest(guessed)+'. '+(ok?v.comment:'A pista mais curta me deixou desconfiada.'),true,caught?'celebrating':'shocked',
      winners.map(p=>p.id));
  }
  async function judgePlans(){
    const plans=players.map((p,i)=>answer.get(i)||'');
    load('A Kami analisa os planos de sobrevivência…');
    const r=await ask('judge',JSON.stringify(plans.map(s=>s||'Passou')),'',task.scene);
    if(!alive)return;
    const valid=exact(r,['results'])&&arr(r.results,count,count,goodResult);
    let best=-1;
    feed=[];
    plans.forEach((plan,i)=>{
      const {score,comment:verdict}=valid&&plan?r.results[i]:localJudge(plan,task.items);
      players[i].score=score;
      add(guest(i)+' · '+(plan||'Tempo esgotado'),score+'% · '+verdict);
      best=Math.max(best,score);
    });
    result('Veredito da Kami · '+best+'% de sobrevivência',best>=80?'Quero essa equipe no próximo apocalipse!':
      'A seguradora pediu um minuto de silêncio.',true,best>=80?'celebrating':'laughing');
  }
  async function phone(){
    if(round===1) {
      chains=players.map((_,i)=>({text:answer.get(i)||'Uma lua de botas',grid:emptyGrid}));
      if(kamiJoins){
        chains.push({text:kamiPhrase(theme,rnd),grid:emptyGrid});
        const own=chains[count-1];
        own.grid=kamiSketch(own.text);
      }
    }else if(round===3){
      const guesses=players.map((_,i)=>answer.get(i)||'Mistério sem solução');
      for(const i of answer.keys())players[i].score++;
      load('A Kami está montando as tirinhas…');
      // Com 2 ou 3 pessoas, a Kami ocupa um lugar na própria cadeia.
      // Com 4, a mesa já está cheia e ela comenta os quadros como convidada.
      const authors=kamiJoins?[...players,{name:'Kami'}]:players;
      const robots=aiPlayer?await Promise.all(chains.map((c,i)=>
        !kamiJoins||i===count-2?ask('phone','',c.grid):null)):[];
      if(!alive)return;
      chains.forEach(({text,grid},i)=>{
        const painter=nextOf(i,authors.length),viewer=nextOf(painter,authors.length),v=robots[i];
        const robot=exact(v,['guess'])&&plain(v.guess,100)?v.guess:robotGuess(grid);
        const guess=viewer===count?robot:guesses[viewer];
        record(authors[i],text);
        record(authors[painter],'',grid);
        record(authors[viewer],guess);
        if(aiPlayer&&(!kamiJoins||viewer===count))add('Kami · Tirinha '+(i+1)+' · '+robot);
        if(viewer!==count&&answerMatch(guess,text)==='match')players[viewer].score+=2;
      });
      result('Do sussurro à obra-prima!','O caminho mais curto entre duas frases é uma confusão em pixels.',true,'laughing');
      return;
    }
    for(const i of answer.keys())players[i].score++;
    round++;newRound();
  }
  function roles(){
    players.forEach((p,i)=>{
      const c=answer.get(i)??i;
      classes.set(i,c);p.role=CLASSES[c];
      p.items=[['Grimório','Chave mestra','Broquel','Poção de luz'][c]];
    });
    newRound();
  }
  async function adventure(){
    const actions=players.map((p,i)=>answer.get(i)??'Aguardar');
    const team=actions.map((a,i)=>typeof a==='string'?a:a===3?SKILLS[classes.get(i)]:task.options[a]);
    const abilities=new Set();
    for(const [i,a] of actions.entries())if(a===3){abilities.add(classes.get(i));advantages.add(i)}
    die=1+rnd(20);
    const critical=die===1||die===20;
    const bonus=Number(abilities.has(0))*4+Number(abilities.has(1))*2;
    const success=die===20||die!==1&&die+bonus>=10;
    const damage=success||abilities.has(2)?0:die===1?40:25;
    const heal=abilities.has(3)?30:0;
    players.forEach((p,i)=>{
      p.hp=Math.max(0,Math.min(100,p.hp+heal-damage));
      if(answer.has(i))p.score+=success?(die===20?5:3):1;
      if(success||abilities.has(1))p.items=[...p.items,['Cristal do sino','Runa do eco','Relógio solar'][round-1]].slice(-3);
    });
    lastRoll=die===1?'Falha crítica! A porta expulsou vocês por falta de etiqueta.':
      die===20?'Crítico épico! A própria noite abriu passagem.':
      success?'Sucesso! A equipe recuperou a relíquia.':'A rota cobrou um preço.';
    const fx=[bonus?'+'+bonus+' no teste':'',damage?'−'+damage+' HP':'',abilities.has(2)?'Escudo ativo':'',heal?'+'+heal+' HP':''].filter(Boolean);
    if(fx.length)lastRoll+=' '+fx.join(' · ');
    feed=[];team.forEach((s,i)=>add(guest(i)+' · '+s));
    add('D20 · '+die+' · '+lastRoll);
    const summary=clean(team.join(' / '),115);
    record({name:'Turno '+round},summary+' · d20 '+die+' · '+lastRoll);
    if(round===total||players.every(p=>p.hp===0)){
      const won=players.some(p=>p.hp>0);
      const endings=won?'A equipe voltou à luz.':'O relógio parou. Vocês viraram lenda.';
      const champions=players.filter(p=>p.hp>0&&p.score===Math.max(...players.map(q=>q.score))&&p.score>0).map(p=>p.id);
      result(endings,lastRoll,true,won?'celebrating':'dark',champions);return;
    }
    const previous=task, context=clean('Plano '+team.join(' / ')+' · d20 '+die+' · '+lastRoll+' · Lugar '+scene+
      ' · '+previous.scene+' · HP '+players.map(p=>p.hp).join(', '),1200);
    round++;
    load(critical?'O dado enlouqueceu!':'A Kami desenha a próxima cena…');
    const response=await ask('turn',context);
    if(!alive)return;
    task=validPrompt('rpg',response)?response:localTurn(previous.location,summary,die,round);
    if(task.location===previous.location)task={...task,location:localTurn(previous.location,summary,die,round).location};
    newRound();
  }
  function tallyQuiz(){
    const right=task.answer;
    players.forEach((p,i)=>{
      const n=answer.get(i),ok=n===right;
      p.combo=ok?p.combo+1:0;
      if(ok)p.score+=2+p.combo;
      add(p.name+' · '+(task.options[n]||'Sem resposta')+(ok?' ✓':''));
    });
    result('Resposta · '+task.options[right],task.explanation,round===total,
      players.some(p=>p.combo>1)?'celebrating':'thinking');
  }
  function compareDuo(){
    let hits=0;
    for(let i=0;i<count;i+=2){
      const match=answer.has(i)&&answer.get(i)===answer.get(i+1);
      for(const j of [i,i+1]){
        if(match)players[j].score+=3;
        add(guest(j)+' · '+(task.options[answer.get(j)]||'Sem resposta'));
      }
      if(match){hits++;matched++}
      pairs++;
    }
    sync=Math.round(100*matched/pairs);
    result(sync+'% de sintonia',hits===count/2?'Vocês dividem um cérebro por Wi-Fi.':
      'A diferença dá tempero. Pelo menos concordamos nisso?',round===total,hits?'celebrating':'laughing');
  }
  function advance(){
    if(!alive)return;
    if(phase==='result'){
      if(round<total){round++;prepare()}
      return;
    }
    if(!timedModes.includes(phase))return;
    switch(mode){
      case 'guess':
      case 'gartic':return finishGuess();
      case 'infiltrado':return phase==='vote'?void judgeSpy():clues();
      case 'tribunal':void judgePlans();return;
      case 'rpg':return phase==='intro'?roles():void adventure();
      case 'telefone':void phone();return;
      case 'blefe':return phase==='vote'?finishFilmVote():filmVote();
      case 'quiz':return tallyQuiz();
      case 'sintonia':return compareDuo();
    }
  }
  function submitted(i,a){
    answer.set(i,a);notes.set(i,'Pronto! Aguardando o restante da turma.');
    if(answer.size===count)advance();
    else notify();
  }
  function tick(){
    if(!alive||!started||duration===0)return;
    const left=elapsed();
    if(!left){advance();return}
    if(mode!=='gartic'&&mode!=='guess')return;
    const hintLevel=1+Math.floor(5*(1-left/duration));
    if(hintLevel>level){level=hintLevel;notify()}
  }
  function act(peerId,a){
    if(!alive||!started||!validPartyAction(a)||phase==='loading'||phase==='end')return false;
    const i=idOrder(players,peerId);
    if(i<0)return false;
    if(duration&&!elapsed()){advance();return false}
    const choices=controls(i);
    if(a.op==='next'){
      if(!choices.canNext)return false;
      if((mode==='gartic'||mode==='guess')&&phase==='play'&&level<5){level++;notify()}
      else advance();
      return true;
    }
    if(a.op==='draw'){
      if(!choices.canDraw)return false;
      if(mode==='gartic')board=a.grid;
      else chains[chainOf(i)].grid=a.grid;
      notify();
      return true;
    }
    if(a.op==='submit'){
      if(!choices.canSubmit||choices.grid===emptyGrid)return false;
      submitted(i,true);return true;
    }
    if(a.op==='pick'){
      if(!choices.options[a.index]||choices.disabled.includes(a.index))return false;
      submitted(i,a.index);return true;
    }
    if(!choices.input)return false;
    const text=a.text.trim();
    if(mode==='guess'||mode==='gartic'){
      const previous=cooldowns.get(i);
      if(previous!==undefined&&now()-previous<180)return false;
      cooldowns.set(i,now());
      guess(i,text);return true;
    }
    if(mode==='infiltrado'&&containsTitle(text,task.subject)){
      notes.set(i,'Evite dizer o tema. Tente outra pista.');notify();return false;
    }
    submitted(i,text);return true;
  }
  function destroy(){
    alive=false;
    answer.clear();pending.clear();notes.clear();cooldowns.clear();advantages.clear();classes.clear();
    chains=[];album=[];board='';task=null;votes=[];feed=[];known=[];
  }
  return {start,act,tick,view,destroy};
}
