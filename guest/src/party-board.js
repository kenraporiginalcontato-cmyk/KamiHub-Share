// Um único desenho lógico de 32 × 32. Histórico, zoom e cursor pertencem ao desenhista.
export const BLANK = '.'.repeat(1024);
export const PALETTE = Object.freeze([
  '#1b122c','#644358','#a06b5c','#fed49b','#fff4e8','#b7bfd6','#64608c','#453684',
  '#374ed2','#3696ff','#61edf4','#37bb70','#adf144','#ffcf38','#f35940','#ff72ae',
]);
const names = ['Tinta','Café','Caramelo','Pêssego','Branco','Prata','Cinza','Violeta',
  'Azul-marinho','Azul','Ciano','Verde','Limão','Amarelo','Vermelho','Rosa'];
const valid = grid=>typeof grid==='string' && /^[.0-9a-f]{1024}$/.test(grid);
const validCell = n=>Number.isInteger(n) && n>=0 && n<32;

// Também é usado nos PNGs da sala. Pontos preservam transparência na exportação.
export function paintGrid(canvas,grid) {
  if (!valid(grid)) return null;
  if(canvas.width!==32)canvas.width=32;
  if(canvas.height!==32)canvas.height=32;
  const ctx=canvas.getContext('2d');
  ctx.clearRect(0,0,32,32);
  let color;
  for (let row=0;row<1024;row+=32) {
    for (let x=0;x<32;) {
      const symbol=grid[row+x];
      let stop=x+1;
      while(stop<32 && grid[row+stop]===symbol) stop++;
      if(symbol!=='.'){
        if(color!==symbol){color=symbol;ctx.fillStyle=PALETTE[parseInt(symbol,16)]}
        ctx.fillRect(x,row>>5,stop-x,1);
      }
      x=stop;
    }
  }
  return canvas;
}

// O balde só cruza arestas. Cada célula é visitada no máximo uma vez.
export function fillPixels(cells,x,y,ink) {
  if(!validCell(x)||!validCell(y)||cells.length!==1024)return;
  const index=y*32+x, original=cells[index];
  if(original===ink)return;
  const todo=[index]; cells[index]=ink;
  const add=i=>{if(cells[i]===original){cells[i]=ink;todo.push(i)}};
  while(todo.length){
    const i=todo.pop();
    if(i%32)add(i-1);
    if(i%32!==31)add(i+1);
    if(i>=32)add(i-32);
    if(i<992)add(i+32);
  }
}

export function strokePixels(cells,x,y,endX,endY,ink,width) {
  if(![x,y,endX,endY].every(validCell)||cells.length!==1024||![1,2].includes(width))return;
  const dx=Math.abs(endX-x),dy=Math.abs(endY-y),sx=x<endX?1:-1,sy=y<endY?1:-1;
  let error=dx-dy;
  for(;;){
    const i=y*32+x;
    cells[i]=ink;
    if(width===2){
      if(x<31)cells[i+1]=ink;
      if(y<31)cells[i+32]=ink;
      if(x<31&&y<31)cells[i+33]=ink;
    }
    if(x===endX&&y===endY)break;
    const twice=error*2;
    if(twice>-dy){error-=dy;x+=sx}
    if(twice<dx){error+=dx;y+=sy}
  }
}

const element=(parent,tag,cls)=>{
  const el=document.createElement(tag);el.className='pv-'+cls;parent.append(el);return el;
};
export function mountBoard(parent,{grid,send,submit,canSubmit,canUndo=()=>true}){
  const root=element(parent,'div','draw');
  const box=element(root,'div','viewport');
  const paper=element(box,'div','paper');
  const canvas=element(paper,'canvas','canvas');
  canvas.id='pv-canvas';
  canvas.tabIndex=0;
  canvas.setAttribute('aria-label','Desenho em 32 por 32 pixels. Use setas e espaço para pintar.');
  const cursor=element(paper,'span','cursor');
  const tools=element(root,'div','tools');
  const palette=element(tools,'div','palette');
  const row=element(tools,'div','tool-row');
  const controls=element(tools,'div','tool-row');
  const abort=new AbortController(), opts={signal:abort.signal};
  const actions=new Map(),colors=new Map();
  const history=[];
  let pixels=Array.from(valid(grid)?grid:BLANK),lastSent=pixels.join('');
  let active=null,mode='one',ink='0',start='',last,zoom=false,clock=0,next=0,queued=false;
  let caret={x:15,y:15};
  function draw(){
    const data=pixels.join('');
    finish.disabled=data===BLANK;
    paintGrid(canvas,data);
  }
  function deliver(){
    clearTimeout(clock);clock=0;
    const value=pixels.join('');
    if(lastSent===value)return true;
    next=performance.now()+205;
    if(send(value)===false)return false;
    lastSent=value;
    return true;
  }
  function queue(){
    if(clock)return;
    clock=setTimeout(deliver,Math.max(0,next-performance.now()));
  }
  function sync(){
    for(const [k,b] of actions)b.setAttribute('aria-pressed',String(k===mode));
    for(const [k,b] of colors)b.setAttribute('aria-pressed',String(k===ink&&mode!=='erase'));
    undo.disabled=!history.length;
    zoomBtn.setAttribute('aria-pressed',String(zoom));
    zoomBtn.textContent=zoom?'Reduzir':'Ampliar';
    pan.hidden=!zoom;
    paper.classList.toggle('pv-zoomed',zoom);
    box.classList.toggle('pv-panning',mode==='pan');
  }
  function tool(newMode){mode=newMode;sync()}
  function button(place,text,id,click){
    const el=element(place,'button','button');
    el.textContent=text;el.type='button';
    if(id) el.id='pv-'+id;
    el.addEventListener('click',click);
    return el;
  }
  for(const [i,color] of PALETTE.entries()){
    const code=i.toString(16),b=button(palette,'','',()=>{
      ink=code;if(mode==='erase'||mode==='pan')mode='one';sync();
    });
    colors.set(code,b);
    b.className='pv-color';
    b.style.backgroundColor=color;
    b.dataset.color=code;b.title=names[i];b.setAttribute('aria-label',names[i]);
  }
  for(const [k,t] of [['one','1 px'],['two','2 px'],['fill','Balde'],['erase','Borracha']]){
    actions.set(k,button(row,t,k,()=>tool(k)));
  }
  const undo=button(controls,'Desfazer','undo',rewind);
  const zoomBtn=button(controls,'Ampliar','zoom',()=>{
    zoom=!zoom;
    if(!zoom&&mode==='pan')mode='one';
    sync();
    if(zoom){
      box.scrollLeft=(box.scrollWidth-box.clientWidth)/2;
      box.scrollTop=(box.scrollHeight-box.clientHeight)/2;
    }
  });
  const pan=button(controls,'Mover','pan',()=>tool(mode==='pan'?'one':'pan'));
  actions.set('pan',pan);
  const finish=button(tools,'Entregar desenho','submit',()=>{
    end();
    if(deliver())submit();
  });
  finish.classList.add('pv-primary');finish.hidden=!canSubmit;
  function rewind(){
    if(active!==null||!history.length)return;
    pixels=Array.from(history.pop());
    sync();draw();queue();
  }
  function point(event){
    const r=canvas.getBoundingClientRect();
    const map=(v,origin,length)=>Math.max(0,Math.min(31,Math.floor((v-origin)*32/length)));
    return {x:map(event.clientX,r.left,r.width),y:map(event.clientY,r.top,r.height)};
  }
  function mark(p){
    if(mode==='fill')fillPixels(pixels,p.x,p.y,ink);
    else strokePixels(pixels,last.x,last.y,p.x,p.y,mode==='erase'?'.':ink,mode==='two'?2:1);
    last=p;
    if(!queued){
      queued=true;
      queueMicrotask(()=>{queued=false;if(!abort.signal.aborted)draw()});
    }
    queue();
  }
  function end(e){
    if(e && e.pointerId!==active)return;
    if(active===null)return;
    if(start!==pixels.join('')){
      if(history.length===48)history.shift();
      history.push(start);
    }
    active=null;
    sync();
  }
  canvas.addEventListener('pointerdown',e=>{
    if(active!==null||mode==='pan'||e.button!==0)return;
    e.preventDefault();
    cursor.hidden=true;
    active=e.pointerId;
    canvas.setPointerCapture(active);
    start=pixels.join('');
    last=point(e);
    mark(last);
  });
  canvas.addEventListener('pointermove',e=>{
    if(e.pointerId!==active||mode==='fill')return;
    const p=point(e);
    if(p.x!==last.x||p.y!==last.y)mark(p);
  });
  for(const name of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(name,end);
  canvas.addEventListener('keydown',e=>{
    const dir={ArrowRight:[1,0],ArrowLeft:[-1,0],ArrowDown:[0,1],ArrowUp:[0,-1]}[e.key];
    if(active!==null||mode==='pan'||(!dir && e.key!==' ' && e.key!=='Enter'))return;
    e.preventDefault();e.stopPropagation();
    if(dir){
      caret={x:Math.min(31,Math.max(0,caret.x+dir[0])),y:Math.min(31,Math.max(0,caret.y+dir[1]))};
    }else{
      start=pixels.join('');active=-1;last=caret;mark(caret);end();
    }
    cursor.style.left=caret.x*100/32+'%';cursor.style.top=caret.y*100/32+'%';
    cursor.hidden=false;
    cursor.scrollIntoView({block:'nearest',inline:'nearest'});
  });
  cursor.hidden=true;
  canvas.addEventListener('blur',()=>cursor.hidden=true);
  document.addEventListener('keydown',e=>{
    if(!canUndo()||e.isComposing||!(e.ctrlKey||e.metaKey)||e.key.toLowerCase()!=='z'||e.shiftKey||
       e.target?.closest?.('input,textarea,[contenteditable=true]')||!root.getClientRects().length)return;
    e.preventDefault();e.stopPropagation();rewind();
  },{...opts,capture:true});
  draw();sync();
  return {
    allowSubmit(value){finish.hidden=!value},
    destroy(){abort.abort();clearTimeout(clock);root.remove()},
  };
}
