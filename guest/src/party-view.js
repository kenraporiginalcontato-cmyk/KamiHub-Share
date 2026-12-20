// Só recebe o recorte autorizado para o participante. O host valida toda ação.
import { mountBoard, paintGrid } from './party-board.js?v=146';
import { worldCanvas } from './kami_world_assets.js?v=146';
export { paintGrid };
const label={loading:'Preparando',intro:'Preparação',play:'Valendo',vote:'Votação',result:'Revelação',end:'Resultado final'};
const element=(parent,tag,cls,text)=>{
  const el=document.createElement(tag);
  el.className='pv-'+cls;
  if(text!=null)el.textContent=text;
  parent.append(el);
  return el;
};
function button(parent,name,text,action) {
  const el=element(parent,'button',name,text);
  el.type='button';
  el.classList.add('pv-button');
  el.onclick=action;
  return el;
}
function put(el,text){
  el.hidden=!text;
  if(el.textContent!==text)el.textContent=text;
}
function nextLabel(v){
  if(v.phase==='vote')return 'Encerrar votação';
  if(v.phase==='play'){
    if(v.mode==='guess')return v.level<5?'Revelar próxima pista':'Revelar resposta';
    if(v.mode==='gartic')return v.level<5?'Revelar outra letra':'Encerrar rodada';
    if(v.mode==='quiz')return 'Revelar resposta';
    if(v.mode==='infiltrado')return 'Ir à votação';
    if(v.mode==='rpg')return 'Resolver turno';
    return 'Encerrar respostas';
  }
  if(v.phase==='intro')return 'Começar';
  return v.round>=v.total?'Ver resultado':'Avançar';
}

function scoreboard(target,v){
  target.replaceChildren();
  for(const person of v.players){
    const winner=v.winners.includes(person.id);
    const badge=element(target,'li','person');
    badge.classList.toggle('pv-champion',winner);
    badge.classList.toggle('pv-mine',v.me===person.id);
    const name=element(badge,'span','who',(winner?'★ ':'')+person.name);
    if(v.me===person.id) name.title='Você';
    if(v.mode==='rpg'&&person.role){
      element(badge,'small','role',person.role);
      element(badge,'span','life','♥ '+person.hp);
      const bag=element(badge,'div','bag');
      bag.title='Inventário de '+person.name;
      for(let i=0;i<3;i++){
        const entry=person.items[i];
        element(bag,'span','slot',entry||'·').title=entry||'Espaço disponível';
      }
    }else{
      if(person.ready&&!v.done)element(badge,'span','check','✓').title='Respondeu';
      if(v.mode==='quiz'&&person.combo>=2)element(badge,'strong','combo','🔥 ×'+person.combo);
      element(badge,'strong','points',person.score+' pts');
    }
  }
}
function album(target,v,ctx,animate){
  target.replaceChildren();
  if(!v.album.length){target.hidden=true;return}
  target.hidden=false;
  const phone=v.mode==='telefone';
  element(target,'h4','album-title',phone?'Da frase ao desenho':v.mode==='rpg'?'Diário da aventura':'Galeria da sala');
  const list=element(target,'ol','entries');
  for(const [index,item] of v.album.entries()){
    const entry=element(list,'li','entry');
    if(phone){
      const step=['Frase','Desenho','Palpite'][index%3];
      element(entry,'small','episode','Tirinha '+(Math.floor(index/3)+1)+' · '+step);
    }
    if(animate&&phone){
      entry.classList.add('pv-appear');
      entry.style.animationDelay=(Math.min(index,12)*140)+'ms';
    }
    element(entry,'strong','by',item.author);
    if(item.grid){
      const draw=element(entry,'canvas','mini');
      draw.setAttribute('aria-label','Desenho de '+item.author);
      paintGrid(draw,item.grid);
    }
    if(item.text)element(entry,'p','caption',item.text);
    if(item.grid){
      const save=button(entry,'sticker','Salvar figurinha',()=>ctx.exportArt('sticker',v,index));
      save.dataset.index=String(index);
    }
  }
  if(phone)button(target,'album','Baixar tirinha em PNG',()=>ctx.exportArt('album',v)).classList.add('pv-primary');
}

export function mountPartyView(ctx){
  const root=element(ctx.panel,'div','game');
  const head=element(root,'div','meta');
  const turn=element(head,'strong','turn');
  const clock=element(head,'div','clock');
  const track=element(clock,'div','track');
  const time=element(track,'div','time');
  const seconds=element(clock,'span','seconds');
  const people=element(root,'ul','scores');
  const main=element(root,'div','main');
  const stage=element(main,'div','stage');
  const scene=element(stage,'div','scene');
  const die=element(stage,'div','die');
  const words=element(main,'div','words');
  const question=element(words,'h3','prompt');
  const hints=element(words,'ol','hints');
  const card=element(words,'div','card');
  const reveal=button(card,'reveal','Só você vê · Ocultar',()=>{
    secret.hidden=!secret.hidden;
    reveal.textContent=secret.hidden?'Ver minha carta':'Só você vê · Ocultar';
    reveal.setAttribute('aria-expanded',String(!secret.hidden));
  });
  const secret=element(card,'strong','secret');
  const commentary=element(words,'p','comment');
  commentary.setAttribute('role','status');
  const sync=element(words,'div','sync');
  const picks=element(words,'div','picks');
  const form=element(words,'form','answer');
  const text=element(form,'input','text');
  text.id='pv-text';text.type='text';text.maxLength=160;text.autocomplete='off';
  text.spellcheck=false;text.enterKeyHint='send';
  const send=button(form,'send','Enviar',null);
  send.id='pv-send';send.type='submit';send.classList.add('pv-primary');
  const drawing=element(root,'div','drawing');
  const feed=element(root,'ol','feed');
  feed.setAttribute('aria-label','O que a sala disse');
  const gallery=element(root,'div','gallery');
  const tools=element(root,'div','foot');
  const poster=button(tools,'poster','Baixar pôster da aventura',()=>ctx.exportArt('poster',view));
  const next=button(tools,'next','Avançar',()=>{if(view?.canNext&&ctx.isHost())ctx.act({op:'next'})});
  next.id='pv-next';next.classList.add('pv-primary');
  const gentle=matchMedia('(prefers-reduced-motion: reduce)');
  const motion=()=>!gentle.matches&&!ctx.isEco()&&!document.hidden;
  let view,board,sceneKey='',gridCanvas,dieKey='',timer=0,deadline=0,dieTimer=0;
  let scoreKey='',picksKey='',albumKey='',feedKey='',syncKey='';
  form.onsubmit=e=>{
    e.preventDefault();
    const answer=text.value.trim();
    if(!answer||!view?.input)return;
    if(/[<>\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069]/u.test(answer)||[...answer].length>160){
      ctx.notify('Use uma frase de até 160 caracteres, sem sinais de maior ou menor.');
      return;
    }
    if(ctx.act({op:'text',text:answer})!==false)text.value='';
  };
  function drawTime(){
    if(clock.hidden||!view||document.hidden||!root.getClientRects().length){clearInterval(timer);timer=0;return}
    const ms=Math.max(0,deadline-performance.now());
    const value=Math.ceil(ms/1000)+'s';
    if(seconds.textContent!==value)seconds.textContent=value;
    time.style.transform='scaleX('+Math.min(1,ms/view.duration)+')';
    clock.classList.toggle('pv-urgent',ms<=5000);
    if(!ms){clearInterval(timer);timer=0}
  }
  function animateClock(){
    clearInterval(timer);timer=0;
    if(clock.hidden||document.hidden||!view)return;
    timer=setInterval(drawTime,ctx.isEco()?1000:250);
    drawTime();
  }
  function dice(value){
    clearTimeout(dieTimer);
    die.replaceChildren();
    die.hidden=!value;
    if(!value)return;
    const canvas=element(die,'canvas','d20');
    canvas.setAttribute('aria-label','Dado de vinte lados, resultado '+value);
    const roll=element(die,'strong','roll',value===1?'Falha crítica':value===20?'Crítico épico':'d20 · '+value);
    roll.classList.toggle('pv-crit',value===20);
    const theme=ctx.getTheme();
    let n=0;
    function frame(){
      const done=n>=6||!motion();
      worldCanvas({kind:'d20',frame:done?0:n%4,value:done?value:(n*7+3)%20+1,theme},1,canvas);
      n++;
      roll.hidden=!done;
      if(!done)dieTimer=setTimeout(frame,76);
    }
    frame();
  }
  function update(v){
    if(!v){reset();return}
    const prev=view;
    const changed=!prev||v.mode!==prev.mode||v.round!==prev.round||v.turn!==prev.turn||prev.phase!==v.phase;
    view=v;root.hidden=false;
    root.dataset.mode=v.mode;
    root.dataset.phase=v.phase;
    root.dataset.theme=ctx.getTheme();
    put(turn,(label[v.phase]||'Rodada')+(v.total>1&&!v.done?' · '+v.round+'/'+v.total:''));
    clock.hidden=!v.duration||v.done;
    if(v!==prev)deadline=performance.now()+v.remaining;
    if(!timer||changed||clock.hidden)animateClock();
    const score=JSON.stringify([v.players,v.me,v.winners,v.done,v.mode]);
    if(scoreKey!==score){scoreKey=score;scoreboard(people,v)}
    const watchGrid=!v.canDraw&&!!v.grid&&(v.mode==='gartic'||v.mode==='telefone');
    const art=JSON.stringify([v.scene,v.level,v.mode,watchGrid]);
    if(art!==sceneKey){
      sceneKey=art;
      scene.replaceChildren();gridCanvas=null;
      if(watchGrid){
        gridCanvas=element(scene,'canvas','grid');
        gridCanvas.setAttribute('aria-label','Desenho da rodada');
      }else if(v.scene){
        scene.append(ctx.scene(v.scene,v.mode==='guess'?v.level:5));
        if(v.mode==='guess'&&!v.done)element(scene,'span','clue','Pista '+v.level+' de 5');
      }
      scene.hidden=!scene.childElementCount;
    }
    if(gridCanvas&&(v.grid!==prev?.grid||changed))paintGrid(gridCanvas,v.grid);
    if(dieKey!==v.die||changed){dieKey=v.die;dice(v.die)}
    stage.hidden=scene.hidden&&die.hidden;
    main.classList.toggle('pv-wide',stage.hidden);
    put(question,v.prompt);
    if(changed||v.secret!==prev?.secret){
      card.hidden=!v.secret;
      secret.textContent=v.secret;
      secret.hidden=false;
      reveal.textContent='Só você vê · Ocultar';
      reveal.setAttribute('aria-expanded','true');
    }
    put(commentary,v.comment);
    const harmony=JSON.stringify([v.mode,v.sync,v.record]);
    if(syncKey!==harmony){
      syncKey=harmony;
      sync.hidden=v.mode!=='sintonia';
      sync.replaceChildren();
      if(!sync.hidden){
        const details=element(sync,'div','match');
        element(details,'strong','match-label','Sintonia · '+v.sync+'%');
        element(details,'span','record','Recorde '+v.record+'%');
        const bar=element(sync,'div','love');
        for(let i=0;i<20;i++)element(bar,'span',i*5<v.sync?'lit':'empty');
      }
    }
    const options=JSON.stringify([v.options,v.disabled,v.turn]);
    if(picksKey!==options){
      picksKey=options;
      picks.replaceChildren();
      picks.hidden=!v.options.length;
      for(const [index,option] of v.options.entries()){
        const b=button(picks,'pick',option,()=>ctx.act({op:'pick',index}));
        b.dataset.index=String(index);
        b.disabled=v.disabled.includes(index);
      }
    }
    if(changed||form.hidden!==!v.input)text.value='';
    form.hidden=!v.input;
    text.placeholder=v.input;text.setAttribute('aria-label',v.input);
    if((changed||!v.canDraw)&&board){board.destroy();board=null}
    drawing.hidden=!v.canDraw;
    if(v.canDraw){
      if(!board)board=mountBoard(drawing,{
        grid:v.grid,canSubmit:v.canSubmit,send:grid=>ctx.act({op:'draw',grid}),
        submit:()=>{if(view?.canSubmit)ctx.act({op:'submit'})},
      });
      board.allowSubmit(v.canSubmit);
    }
    const clues=v.phase==='play'?(v.mode==='guess'?v.level:v.mode==='gartic'?1:0):0;
    const log=JSON.stringify([clues,v.feed]);
    if(log!==feedKey){
      feedKey=log;feed.replaceChildren();hints.replaceChildren();
      const visibleHints=v.mode==='gartic'&&v.canDraw?[]:v.feed.slice(0,clues);
      hints.hidden=!visibleHints.length;
      for(const line of visibleHints)element(hints,'li','tip',line);
      const messages=v.feed.slice(clues);
      feed.hidden=!messages.length;
      for(const line of messages)element(feed,'li','line',line);
      feed.scrollTop=feed.scrollHeight;
    }
    const entries=JSON.stringify(v.album);
    if(albumKey!==entries){albumKey=entries;album(gallery,v,ctx,motion())}
    gallery.hidden=!v.album.length||(!v.done&&v.phase!=='result');
    poster.hidden=!(v.mode==='rpg'&&v.done);
    next.hidden=!v.canNext||!ctx.isHost();
    next.textContent=nextLabel(v);
    tools.hidden=next.hidden&&poster.hidden;
    if(changed)ctx.panel.scrollTop=0;
  }
  function reset(){
    clearTimeout(dieTimer);
    clearInterval(timer);timer=0;
    board?.destroy();board=null;
    view=null;root.hidden=true;
    scoreKey=sceneKey=dieKey=albumKey=feedKey=picksKey=syncKey='';
    for(const e of [question,secret,commentary,scene,die,people,gallery,picks,feed,hints,sync])e.replaceChildren();
    text.value='';
  }
  root.hidden=true;
  document.addEventListener('visibilitychange',animateClock);
  return {update,destroy(){
    reset();
    document.removeEventListener('visibilitychange',animateClock);
    root.remove();
  }};
}
