// Coordenadas em pixels do palco, medidas no ponto de apoio dos pés.
// O relógio recebe somente tempo ativo. Não há timer individual por personagem.
import { MENU, SMALL_TALK } from './live-cast.js?v=150';

const clamp=(x,min,max)=>Math.max(min,Math.min(max,x));
const lerp=(a,b,t)=>a+(b-a)*t;
const random=(w,a,b)=>lerp(a,b,w.random());

export function floorPlan(width,height,count,expanded,free=height){
  if(!count||width<=0||height<=0||(!expanded&&free<30))return null;
  const size=Math.floor(expanded
    ? Math.min(184,height*(count>=6 ? .264 : .29),width*(count<=2 ? .36 : count<=4 ? .266 : .21))
    : Math.min(104,free*.8,width*.85/count));
  if(size<1)return null;
  const edge=Math.max(width*.10,size*.59);
  const top=expanded?height*.64:Math.min(height-5,height-free+size*.95);
  return {left:edge,right:width-edge,top,bottom:expanded?height*.95:height-5,size,expanded};
}

export function perspective(f,y){
  return f.expanded ? .88+.16*(y-f.top)/(f.bottom-f.top) : 1;
}

// O destino mais espaçoso entre alguns pontos do tapete evita formar filas
// nas bordas. Na faixa estreita cada ator tem espaço para voltar sem se cruzar.
function destination(w,a){
  const {left,right,top,bottom,size,expanded}=w.floor;
  const lane=(right-left)/w.actors.length;
  const lo=expanded?left:left+lane*a.id;
  const hi=expanded?right:lo+lane;
  let score=-Infinity;
  for(let i=0;i<8;i++){
    const x=random(w,lo,hi),y=random(w,top,bottom);
    let gap=size,passage=size;
    for(const b of w.actors){
      if(a===b)continue;
      gap=Math.min(gap,Math.hypot(b.x-x,(b.y-y)*1.2));
      // Evitar uma rota que já nasce obstruída, mesmo se o destino estiver livre.
      const dx=x-a.x,dy=y-a.y;
      const k=clamp(((b.x-a.x)*dx+(b.y-a.y)*dy)/(dx*dx+dy*dy||1),0,1);
      passage=Math.min(passage,Math.hypot(b.x-a.x-k*dx,b.y-a.y-k*dy));
    }
    const value=gap+passage*1.7+Math.min(size,Math.abs(x-a.x))*.5+Math.min(size,Math.abs(y-a.y))*.72;
    if(value>score){a.tx=x;a.ty=y;score=value}
  }
  a.speed=random(w,36,62);
  a.lastX=a.x;a.lastY=a.y;a.stuck=0;
}

function walk(w,a){
  a.action='walk';
  a.start=w.time;
  a.called=false;
  destination(w,a);
}

function stop(w,a,action,duration,face='front'){
  a.called=false;
  a.start=w.time;
  a.until=w.time+duration;
  a.action=action;
  a.face=face;
}

export function createRoom(floor,count,climate,rng=Math.random){
  const {left,right,top,bottom,expanded}=floor;
  const w={floor,climate,random:rng,time:0,actors:[],dialog:null,nextTalk:1900,
    nextFront:count===1?9200:8000,turn:0,comment:0,contact:null};
  for(let id=0;id<count;id++){
    const x=lerp(left,right,expanded&&count>2 ? (id+.16)/(count-.68) : (id+.5)/count);
    const depth=expanded&&count>1 ? (id%2 ? .87 : .12) : .5;
    w.actors.push({id,x,y:lerp(top,bottom,depth),face:'front',stride:rng()*2,
      nextMeal:(count===1?5600:3000)+id*2700,meal:id,
      nextPlay:10500+id*1900,nextRest:18000+id*10500,rests:id});
  }
  for(const a of w.actors)walk(w,a);
  return w;
}

// Unidades elípticas: pode passar atrás de um colega, mas não ocupar o
// mesmo lugar. Durante um chamado o colega cede passagem ao mascote.
function separate(w){
  const {left,right,top,bottom,size,expanded}=w.floor;
  const rx=size*(expanded ? .86 : .76),ry=size*.74;
  const yielding=w.actors[0].called;
  const passes=yielding?7:3;
  for(let pass=0;pass<passes;pass++){
    let touched=false;
    for(const a of w.actors)for(let i=a.id+1;i<w.actors.length;i++){
      const b=w.actors[i];
      const dx=(b.x-a.x)/rx,dy=expanded?(b.y-a.y)/ry:0;
      if(Math.abs(dx)>=1||Math.abs(dy)>=1)continue;
      const d=Math.hypot(dx,dy);
      if(d>=1)continue;
      const pushX=rx*(1-d)*(d?dx/d:1),pushY=ry*(1-d)*(d?dy/d:0);
      const mobileA=a.action==='walk',mobileB=b.action==='walk';
      const weight=a.called?0:yielding||mobileA===mobileB ? .5 : Number(mobileA);
      const x=a.x,y=a.y;
      a.x=clamp(x-pushX*weight,left,right);
      a.y=clamp(y-pushY*weight,top,bottom);
      const bx=b.x,by=b.y;
      b.x=clamp(bx+pushX+a.x-x,left,right);
      b.y=clamp(by+pushY+a.y-y,top,bottom);
      if(a.called){
        // Na borda, ceder para o lado livre em vez de prender o par no canto.
        if(b.x-left<rx*.42||right-b.x<rx*.42)b.y=clamp(b.y+(a.ty<(top+bottom)/2?2:-2),top,bottom);
        if(b.y-top<ry*.42||bottom-b.y<ry*.42)b.x=clamp(b.x+(a.tx<(left+right)/2?2:-2),left,right);
        if(pass<passes-1){touched=true;continue}
        const gap=Math.hypot((b.x-x)/rx,(b.y-y)/ry);
        if(gap>0&&gap<1){
          a.x=clamp(b.x+(x-b.x)/gap,left,right);
          a.y=clamp(b.y+(y-b.y)/gap,top,bottom);
        }
      }else{
        a.x=clamp(x+(b.x-bx)-pushX,left,right);
        a.y=clamp(y+(b.y-by)-pushY,top,bottom);
      }
      touched=true;
    }
    if(!touched)break;
  }
}

function move(w,a,ms){
  const dx=a.tx-a.x,dy=a.ty-a.y,d=Math.hypot(dx,dy);
  const step=Math.min(d,ms*a.speed/1000);
  if(d>0){
    a.x+=step*dx/d;
    a.y+=step*dy/d;
    if(Math.abs(dx)>.5||a.face==='front')a.face=dx<0?'left':'right';
  }
  a.stride+=ms/260;
  if(a.called){
    if(d<a.closest-5){a.closest=d;a.progress=w.time}
    // Se o destino for ocupado, cumprimentar no ponto mais próximo
    // após 5 s sem avanço, sem abandonar a caminhada para sempre.
    if(d<=step||w.time-a.progress>=5000)return stop(w,a,'play',1110);
  }else if(d<=step){
    destination(w,a);
  }else{
    a.stuck+=ms;
    if(a.stuck>=340){
      if(Math.hypot(a.x-a.lastX,a.y-a.lastY)<6)destination(w,a);
      a.lastX=a.x;a.lastY=a.y;a.stuck=0;
    }
  }
}

function activities(w,a,ms){
  if(a.action!=='walk'){
    if(w.time<a.until)return;
    walk(w,a);
  }
  if(!a.called&&w.time-a.start>850){
    if(w.time>=a.nextMeal){
      a.food=MENU[a.meal++%MENU.length];
      a.nextMeal=w.time+random(w,20300,24800);
      return stop(w,a,'eat',3000);
    }
    if(w.time>=a.nextPlay){
      a.nextPlay=w.time+random(w,17500,21300);
      return stop(w,a,'play',1110);
    }
    if(w.time>=a.nextRest){
      a.nextRest=w.time+random(w,89000,103000);
      a.chair=!!(a.rests%4);
      return stop(w,a,a.rests++%2?'seat':'nap',random(w,4000,6000));
    }
  }
  move(w,a,ms);
}

// Um único balão de fala por vez. Os demais continuam suas próprias rotas.
function converse(w){
  if(w.contact&&w.time>=w.contact.end)w.contact=null;
  if(w.dialog&&w.time>=w.dialog.end)w.dialog=null;
  if(w.contact||w.dialog||w.time<Math.min(w.nextTalk,w.nextFront))return;
  const n=w.actors.length;
  const available=w.actors.filter(a=>a.action==='walk'&&!a.called);
  if(!available.length)return;
  const period=n===1?24100:Math.max(11000,61000/n);
  if(w.nextTalk<=w.nextFront){
    if(n>1&&available.length<2)return;
    let first=available[0],second;
    let best=Infinity;
    for(const a of available)for(const b of available){
      if(a.id>=b.id)continue;
      const dx=Math.abs(a.x-b.x),dy=Math.abs(a.y-b.y);
      const score=Math.hypot(dx,dy*1.5)+Math.max(0,w.floor.size*.5-dx)*2;
      if(score<best){first=a;second=b;best=score}
    }
    // Em um palco largo, aproximar a dupla antes de iniciar o diálogo.
    // O limite evita que uma cadeira no caminho silencie a sala.
    if(second&&w.floor.expanded&&best>w.floor.size*1.75&&w.time-w.nextTalk<5000){
      first.tx=second.x;first.ty=second.y;
      second.tx=first.x;second.ty=first.y;
      return;
    }
    if(second&&w.turn++%2)[first,second]=[second,first];
    const duration=second?4800:3200;
    const face=second&&first.x>second.x?'left':'right';
    stop(w,first,'chat',duration,second?face:'front');
    if(second)stop(w,second,'chat',duration,face==='left'?'right':'left');
    w.dialog={first,second,reply:w.time+2400,end:w.time+duration};
    w.nextTalk=w.time+period;
  }else{
    const first=available[w.comment%available.length];
    const duration=n===1?2500:4500;
    stop(w,first,'front',duration);
    w.dialog={first,comment:w.comment++,end:first.until};
    w.nextFront=w.time+period;
  }
}

export function advanceRoom(w,delta){
  while(delta>0){
    const ms=Math.min(50,delta);
    delta-=ms;
    w.time+=ms;
    for(const a of w.actors)activities(w,a,ms);
    separate(w);
    converse(w);
  }
}

export function speech(w){
  if(w.contact)return w.contact;
  const d=w.dialog;
  if(!d)return null;
  if(d.comment!=null)return {index:d.first.id,kind:'fourth',number:d.comment};
  const reply=d.second&&w.time>=d.reply;
  const text=SMALL_TALK[w.climate]||SMALL_TALK['natal-classico'];
  return {index:(reply?d.second:d.first).id,kind:'chat',text:text[d.second?(reply?1:0):2]};
}

function interrupt(w,a){
  if(w.contact?.index===a.id)w.contact=null;
  const d=w.dialog;
  if(d&&(a===d.first||a===d.second)){
    for(const b of [d.first,d.second])if(b&&b!==a)walk(w,b);
    w.dialog=null;
  }
}

export function greet(w,index,kind){
  const a=w.actors[index];
  if(!a)return;
  interrupt(w,a);
  stop(w,a,kind,kind==='pet'?2500:1400);
  w.contact={index,kind,end:a.until};
}

export function callPet(w,x,y){
  const {left,right,top,bottom,expanded}=w.floor;
  if(!expanded||y<top-5||y>bottom+5)return;
  const a=w.actors[0];
  interrupt(w,a);
  a.action='walk';
  a.start=w.time;
  a.speed=62;
  a.tx=clamp(x,left,right);
  a.ty=clamp(y,top,bottom);
  a.closest=Infinity;
  a.progress=w.time;
  a.called=true;
}

// Pés fixos no pouso: a sombra e os adereços de cenário não giram com o corpo.
export function poseAt(a,time){
  const age=time-a.start;
  const walk=a.action==='walk',jump=a.action==='pet'||a.action==='play';
  const cycle=walk?a.stride:Math.min(3,age/370);
  const u=cycle%1;
  const arc=4*u*(1-u);
  let lift=0,tilt=0,squash=0;
  if(walk||jump&&cycle<3){
    lift=arc*(walk ? .085 : .143);
    tilt=arc*(Math.floor(cycle)%2?5:-5);
    squash=1-2*arc;
  }else if(['chat','hover','front'].includes(a.action)){
    lift=.029*Math.abs(Math.sin(age/185));
    tilt=3*Math.sin(age/185);
  }else if(a.action==='nap'||a.action==='seat'){
    lift=a.action==='nap' ? .08 : .15;
    if(a.action==='nap')tilt=-8;
  }
  return {lift,tilt,sx:1+squash*(squash>0 ? .06 : .04),sy:1-squash*(squash>0 ? .06 : .05),
    dust:walk&&u<.4,shadow:1-lift*2.65};
}
