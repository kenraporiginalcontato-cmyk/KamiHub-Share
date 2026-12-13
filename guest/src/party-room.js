import { createParty } from './party-engine.js?v=100';
import { validPartyAction,validPartyView,MODES,plain,clean,int,exact,token } from './party-rules.js?v=100';
import { mountPartyView } from './party-view.js?v=100';
import { worldCanvas } from './kami_world_assets.js?v=100';
import { createRetroTts } from './retro-tts.js?v=100';
import { partyScene,exportArt } from './party-art.js?v=100';

export const GAMES={
  telefone:['Telefone Pixel','Frase, desenho e uma conclusão improvável.','bubble'],
  infiltrado:['Infiltrado da Kami','Dê pistas sem entregar o segredo.','envelope'],
  tribunal:['Tribunal Absurdo','Sobreviva com três objetos e um plano.','d20'],
  rpg:['RPG Vivo','Escolha uma classe e escreva a aventura.','d20'],
  blefe:['Sinopse Falsa','Invente uma história que convença a sala.','popcorn'],
  guess:['Pôster misterioso','Cinco pistas para reconhecer o cenário.','shelf'],
  sintonia:['Sintonia da Dupla','Descubram o quanto vocês combinam.','seat'],
  quiz:['Quiz cultural','Responda antes do tempo e faça combos.','kami'],
  gartic:['Desenho 32×32','Desenhe ou dê palpites com a turma.','capsule'],
};
const gameThemes=['Filmes de terror','Animes','Jogos clássicos','Sexta de Terror','Nosso backlog'];
const universes=['Terror na Mansão','Fantasia Medieval','Cyber-Noir','Anime Shonen','Natal Assombrado'];
const fresh=()=>crypto.randomUUID().replaceAll('-','');
export const enough=(mode,n)=>n>=2&&n<=4&&(mode!=='infiltrado'||n>=3)&&(mode!=='sintonia'||n%2===0);
export function validPartyPacket(p){
  if(p?.op==='hello')return exact(p,['op']);
  if(typeof p?.id!=='string'||!/^[0-9a-f]{32}$/.test(p.id))return false;
  switch(p.op){
    case 'invite':return exact(p,['op','id','mode','theme','ai','robot'])&&MODES.includes(p.mode)&&plain(p.theme,80,0)
      &&typeof p.ai==='boolean'&&typeof p.robot==='boolean';
    case 'answer':return exact(p,['op','id','play','ai'])&&typeof p.play==='boolean'&&typeof p.ai==='boolean';
    case 'stop':return exact(p,['op','id']);
    case 'act':return exact(p,['op','id','seq','turn','action'])&&int(p.seq,1,4294967295)&&int(p.turn,1,256)&&validPartyAction(p.action);
    case 'view':return exact(p,['op','id','seq','v'])&&int(p.seq,1,4294967295)&&validPartyView(p.v);
    default:return false;
  }
}
function add(parent,tag,id,text,cls){
  const el=document.createElement(tag);
  if(id)el.id=id;
  if(text)el.textContent=text;
  if(cls)el.className=cls;
  parent.append(el);return el;
}
function button(parent,id,text,run,cls){
  const el=add(parent,'button',id,text,cls);el.type='button';el.onclick=run;return el;
}
function check(parent,id,label,checked=false){
  const field=add(parent,'label','','','kr-check');
  const box=add(field,'input',id);box.type='checkbox';box.checked=checked;
  add(field,'span','',label);return box;
}
export function mountParty(ctx){
  const client=ctx.getClient(), self=client.localPeerId, host=ctx.isHost;
  const owner=()=>host()?self:client.roomOwnerPeerId;
  const names=()=>ctx.getParticipants().filter(p=>token(p.id)).map(({id,name})=>({id,name:clean(name,24)||'Jogador'}));
  const peers=new Set(), accepted=new Map(), revisions=new Map(), finished=new Set();
  const available=()=>!!invite||names().some(p=>p.id!==self&&peers.has(p.id));
  let invite=null,match=null,active=false,latest=null,dialogView=null,animation,gameTimer,saveTimer,
      requestAbort,wireSeq=0,received=0,rendered='',spoken='',lastInviteAt=0,frame=0,expression='neutral',
      participating=false,stopped=false,voiceEnabled=false,waitingLabel,launch,invitedNames=[],consent=false,dirty=false;
  const voice=createRetroTts({isDeafened:ctx.isQuiet,isAnyoneSpeaking:()=>ctx.getParticipants().some(p=>p.speaking)});
  const dialog=add(document.body,'dialog','party-dialog');
  dialog.setAttribute('aria-labelledby','party-title');
  const heading=add(dialog,'header','party-head'), face=add(heading,'canvas','party-face');
  const title=add(heading,'div','party-caption');
  add(title,'small','','JOGOS DA KAMI   2.0');
  const subtitle=add(title,'strong','party-title','Escolha a partida');
  const tts=button(heading,'party-voice','Voz',()=>{
    if(!voice.getState().supported)return ctx.notify('Voz indisponível neste navegador.');
    voiceEnabled=!voiceEnabled;voice.setEnabled(voiceEnabled);
    tts.setAttribute('aria-pressed',String(voiceEnabled));
    if(voiceEnabled&&latest?.comment)say(latest.comment);
  });
  tts.setAttribute('aria-pressed','false');tts.title='Narração da Kami neste aparelho';
  const close=button(heading,'party-close','Fechar ×',()=>dialog.close());
  const panel=add(dialog,'div','party-content'), footer=add(dialog,'footer','party-footer');
  const hint=add(footer,'div','party-hint');hint.setAttribute('role','status');
  const leave=button(footer,'party-leave','Sair da partida',()=>stop(true));
  const entry=button(ctx.toolbar,'party-open','Jogos da Kami',open);
  const call=button(ctx.stage,'party-invite','',open);
  call.hidden=true;
  dialog.addEventListener('keydown',e=>e.stopPropagation());
  dialog.addEventListener('close',()=>{clearTimeout(animation);voice.setEnabled(false);voiceEnabled=false;
    tts.setAttribute('aria-pressed','false');refresh()});
  function say(text){
    if(voiceEnabled&&!ctx.isQuiet()&&dialog.open)voice.enqueue({author:'Kami',text});
  }
  function portrait(){
    clearTimeout(animation);
    if(!dialog.open||document.hidden||ctx.busy())return;
    const theme=ctx.getTheme();
    worldCanvas({kind:'kami',expression:theme==='terror'&&expression==='neutral'?'dark':expression,theme,frame:frame%4},1,face);
    if(ctx.isEco()||matchMedia('(prefers-reduced-motion: reduce)').matches)return;
    animation=setTimeout(()=>{frame++;portrait()},frame%4===0?1750:220);
  }
  function choose(){
    panel.replaceChildren();panel.scrollTop=0;expression='neutral';portrait();
    subtitle.textContent='Escolha a partida';
    const lead=add(panel,'p','party-lead',host()?'Convide a turma da sala. Cada um joga na própria tela.':'O anfitrião escolhe a partida. Seu convite chega aqui.');
    const games=add(panel,'div','party-picker');
    for(const [mode,[name,copy,kind]] of Object.entries(GAMES)){
      const b=button(games,'','',()=>configure(mode),'kr-card');
      b.dataset.mode=mode;b.disabled=!host();
      const icon={kind,theme:ctx.getTheme()};
      if(kind==='d20')icon.value=mode==='tribunal'?1:20;
      if(kind==='seat')icon.reaction='heart';
      if(kind==='capsule')icon.rarity='mythic';
      b.append(worldCanvas(icon));
      const t=add(b,'div');
      add(t,'strong','',name);add(t,'small','',copy);
      add(t,'span','',mode==='infiltrado'?'3–4 jogadores':mode==='sintonia'?'2 ou 4 jogadores':'2–4 jogadores');
    }
    hint.textContent=host()?'Joguem com o Link Web ou pelo Desktop.':'Aguardando convite do anfitrião.';
    leave.hidden=true;
  }
  function configure(mode){
    panel.replaceChildren();panel.scrollTop=0;
    subtitle.textContent=GAMES[mode][0];hint.textContent=GAMES[mode][1];
    const form=add(panel,'div','party-settings');
    button(form,'party-back','‹ Jogos',choose);
    add(form,'h3','','Tema da rodada');
    const chips=add(form,'div','party-chips');
    const theme=add(form,'input','party-theme');
    theme.maxLength=80;theme.placeholder='Tema livre, ex. uma cidade submersa';theme.setAttribute('aria-label','Tema livre');
    if(mode==='rpg')theme.value='Fantasia Medieval';
    for(const label of (mode==='rpg'?[...universes,'Nosso backlog']:gameThemes)){
      button(chips,'',label,()=>{
        const val=label==='Nosso backlog'?ctx.backlog?.():label;
        if(!val){hint.textContent='Sua lista está vazia. Escolha outro tema.';return}
        theme.value=clean(val,80);
        for(const b of chips.children)b.setAttribute('aria-pressed',String(b.textContent===label));
      });
    }
    const robot=mode==='telefone'?check(form,'party-robot','Incluir a Kami na cadeia de palpites',true):null;
    const online=check(form,'party-ai','Consultar o provedor de IA do anfitrião se todos concordarem');
    add(form,'small','','O modo local funciona sem chave. Com IA, o provedor pode receber tema, respostas e desenhos desta partida.');
    button(form,'party-invite-btn','Convidar a sala',()=>{
      if(ctx.busy()||!host())return;
      invite={op:'invite',id:fresh(),mode,theme:clean(theme.value,80),ai:online.checked,robot:!!robot?.checked};
      participating=true;accepted.set(self,invite.ai);
      for(const id of peers)ctx.send(invite,id);
      lobby();
    },'kr-primary');
  }
  function lobby(){
    if(!invite)return;
    panel.replaceChildren();panel.scrollTop=0;
    subtitle.textContent=GAMES[invite.mode][0];expression='thinking';portrait();
    const row=add(panel,'div','party-lobby');
    add(row,'h3','',invite.theme||'Tema surpresa');
    add(row,'p','',GAMES[invite.mode][1]);
    waitingLabel=add(row,'p','party-players');
    launch=null;
    leave.hidden=false;leave.textContent=host()?'Cancelar':'Recusar';
    if(host()){
      launch=button(row,'party-start','Começar partida',begin,'kr-primary');
      refreshLobby();
    }else if(!participating){
      const online=invite.ai?check(row,'party-consent','Aceito enviar o tema, minhas respostas e desenhos ao provedor de IA do anfitrião.'):null;
      button(row,'party-accept','Quero jogar',()=>{
        consent=!!online?.checked;
        if(!ctx.send({op:'answer',id:invite.id,play:true,ai:consent},owner())){hint.textContent='Aguardando o anfitrião reconectar.';return}
        participating=true;lobby();
      },'kr-primary');
      hint.textContent='A voz e suas respostas privadas ficam nesta tela até você participar.';
    }else{
      waitingLabel.textContent='Você está na partida. Aguardando o anfitrião começar.';
      hint.textContent=consent?'Consulta à IA autorizada.':'Modo local selecionado.';
      leave.textContent='Sair';
    }
  }
  function refreshLobby(){
    if(!invite||!host()||!launch||match)return;
    const playing=names().filter(p=>accepted.has(p.id));
    waitingLabel.textContent=playing.map(p=>p.name).join('  ·  ')+'  ('+playing.length+'/4)';
    launch.disabled=!enough(invite.mode,playing.length);
    hint.textContent=launch.disabled?(invite.mode==='infiltrado'?'Aguardando pelo menos 3 jogadores.':invite.mode==='sintonia'?'Joguem em dupla ou com 4 pessoas.':'Aguardando um amigo entrar e aceitar.'):
      invite.ai&&playing.every(p=>accepted.get(p.id))?'Com IA · todos concordaram.':'Modo local · sem compartilhar com provedores.';
  }
  function begin(){
    if(match||!invite||!host()||ctx.busy())return;
    const players=names().filter(p=>accepted.has(p.id)).sort((a,b)=>Number(b.id===self)-Number(a.id===self));
    if(!enough(invite.mode,players.length))return;
    const offline=!invite.ai||!players.every(p=>accepted.get(p.id));
    for(const p of peers)if(!players.some(item=>item.id===p))ctx.send({op:'stop',id:invite.id},p);
    invitedNames=players.map(p=>p.id);
    const task=requestAbort=new AbortController();
    async function request(payload){
      if(task.signal.aborted)throw Error('Partida encerrada');
      const response=await fetch('/api/kami-ai/party',{
        method:'POST',headers:{'Content-Type':'application/json','X-Kami-Local':'1'},
        body:JSON.stringify({...payload,offline}),signal:AbortSignal.any([task.signal,AbortSignal.timeout(7200)]),
        redirect:'error'
      });
      if(!response.ok)throw Error('Geração indisponível');
      return response.json();
    }
    launch.disabled=true;
    hint.textContent='Kami está preparando a mesa…';
    const controller=match=createParty({players,mode:invite.mode,theme:invite.theme,aiPlayer:invite.robot,
      request,changed:()=>{if(match===controller)queuePublish()}});
    active=true;
    gameTimer=setInterval(()=>controller.tick(),400);
    Promise.resolve(controller.start()).then(queuePublish).catch(()=>{
      if(match===controller){stop(true);hint.textContent='Falha ao abrir a partida. Tente outro tema.'}
    });
  }
  function queuePublish(){
    if(!match||dirty)return;
    dirty=true;
    saveTimer=setTimeout(()=>{dirty=false;publish()},70);
  }
  function publish(target){
    if(!match||!invite||ctx.busy())return;
    const seq=++wireSeq;
    for(const id of invitedNames){
      if(target&&target!==id)continue;
      const v=match.view(id);
      if(!validPartyView(v)||v.me!==id)continue;
      if(id===self)show(v);
      else ctx.send({op:'view',id:invite.id,seq,v},id);
    }
  }
  function act(action){
    if(!latest||latest.done||!invite||!active||ctx.busy()||!validPartyAction(action))return false;
    if(host())return !!match?.act(self,action);
    return ctx.send({op:'act',id:invite.id,turn:latest.turn,seq:++wireSeq,action},owner());
  }
  function show(v){
    if(!invite||v.me!==self||v.mode!==invite.mode||host()!==v.host||v.turn<(latest?.turn||0))return;
    const changed=latest?.turn!==v.turn;
    latest=v;active=true;
    if(v.mode==='sintonia')try{
      const key='kh.party.sync.best',best=Math.min(100,Math.max(0,Number(localStorage.getItem(key))||0));
      v.record=Math.max(best,v.done?v.sync:0);
      if(v.done)localStorage.setItem(key,String(v.record));
    }catch{}
    if(v.done&&!finished.has(invite.id)){
      if(finished.size>=128)finished.delete(finished.values().next().value);
      finished.add(invite.id);clearInterval(gameTimer);
      window.dispatchEvent(new CustomEvent('kami-game-end',{detail:{id:invite.id,bonus:v.winners.includes(self)}}));
    }
    if(!dialogView){
      panel.replaceChildren();
      dialogView=mountPartyView({panel,act,isHost:host,scene:(key,level)=>partyScene(key,level,latest.round*19+7),
        exportArt,isEco:ctx.isEco,getTheme:ctx.getTheme,notify:text=>{hint.textContent=text}});
      ctx.partyMode?.(v.mode);
    }
    hint.textContent=v.done?'Partida concluída · +'+(v.winners.includes(self)?'2 fichas':'1 ficha'):
      v.round+' / '+v.total+'   ·   '+v.players.length+' jogadores';
    subtitle.textContent=GAMES[v.mode][0];leave.hidden=false;
    leave.textContent=v.done?'Voltar aos jogos':host()?'Encerrar partida':'Sair da partida';
    if(expression!==v.expression){expression=v.expression;portrait()}
    dialogView.update(v);
    if(changed)panel.scrollTop=0;
    const line=v.comment||v.prompt;
    if(line&&line!==spoken){spoken=line;say(line)}
    refresh();
  }
  function receive(peer,p){
    if(stopped||!validPartyPacket(p)||!token(peer.id)||!client.peers.has(peer.id))return false;
    const id=peer.id;
    if(p.op==='hello'){
      peers.add(id);
      if(host()&&invite&&!match)ctx.send(invite,id);
      return true;
    }
    if(!host()&&id!==owner())return false;
    if(ctx.busy())return false;
    if(!host()&&p.op==='invite'){
      if(p.id===invite?.id)return false;
      if((active&&!latest?.done)||performance.now()-lastInviteAt<500&&lastInviteAt)return false;
      lastInviteAt=performance.now();
      reset();invite=p;
      if(dialog.open)lobby();
      refresh();return true;
    }
    if(!invite||p.id!==invite.id)return false;
    if(!host()&&p.op==='stop'){
      if(!latest?.done)stop(false);
      return true;
    }
    if(host()&&p.op==='answer'){
      if(match){
        if(!p.play&&accepted.has(id)&&!latest?.done){stop(true);ctx.notify('Um participante saiu. Partida encerrada.')}
        return false;
      }
      if(p.play && (accepted.size<4||accepted.has(id)))accepted.set(id,p.ai);
      else accepted.delete(id);
      refreshLobby();return true;
    }
    if(host()&&match&&p.op==='act'&&invitedNames.includes(id)&&p.seq>(revisions.get(id)||0)){
      const state=match.view(id);
      if(p.turn!==state.turn||state.done)return false;
      revisions.set(id,p.seq);
      return !!match.act(id,p.action);
    }
    if(!host()&&participating&&p.op==='view'&&p.seq>received&&p.v.me===self&&!p.v.host&&p.v.mode===invite.mode){
      received=p.seq;show(p.v);return true;
    }
    return false;
  }
  function open(){
    if(ctx.busy())return ctx.notify('Os jogos ficam disponíveis na sala de espera.');
    ctx.closeToolbar();ctx.stopClassic?.();
    if(!dialog.open)dialog.showModal();
    if(active&&latest){dialogView?.update(latest);ctx.partyMode?.(latest.mode)}
    else if(invite)lobby();else choose();
    portrait();refresh();
  }
  function refresh(){
    if(stopped)return;
    entry.hidden=ctx.busy();
    if(ctx.busy()){
      if(invite||dialog.open)stop(true);
      call.hidden=true;
      return;
    }
    for(const id of peers)if(!client.peers.has(id)){
      peers.delete(id);
      if(!match)accepted.delete(id);
    }
    if(!host()&&invite&&!owner())stop(false);
    refreshLobby();
    call.hidden=dialog.open||!invite;
    if(!call.hidden)call.textContent=(active?'Retomar · ':'Convite · ')+GAMES[invite.mode][0];
    if(ctx.isQuiet())voice.setDeafened(true);else voice.setDeafened(false);
  }
  function sync(id){
    if(stopped)return;
    ctx.send({op:'hello'},id);
    if(host()&&invite){
      if(match)publish(id);else ctx.send(invite,id);
    }
  }
  function reset(){
    clearInterval(gameTimer);clearTimeout(saveTimer);clearTimeout(animation);
    requestAbort?.abort();match?.destroy();dialogView?.destroy();
    if(active)ctx.partyMode?.(null);
    match=null;dialogView=null;active=false;participating=false;consent=false;
    invite=null;latest=null;received=0;launch=null;dirty=false;spoken='';invitedNames=[];
    revisions.clear();accepted.clear();call.hidden=true;
  }
  function stop(broadcast=true){
    if(invite&&broadcast){
      if(host())ctx.send({op:'stop',id:invite.id});
      else if(owner()&&!latest?.done)ctx.send({op:'answer',id:invite.id,play:false,ai:false},owner());
    }
    reset();
    if(dialog.open){if(ctx.busy())dialog.close();else choose()}
  }
  document.addEventListener('visibilitychange',portrait,{signal:ctx.signal});
  for(const id of client.peers.keys())sync(id);
  return {receive,open,stop,sync,available,refresh,destroy(){
    stopped=true;reset();voice.destroy();dialog.remove();entry.remove();call.remove();
  }};
}
