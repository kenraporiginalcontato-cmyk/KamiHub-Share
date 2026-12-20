// Provador compartilhado. Experimentar uma peça nunca altera o perfil nem envia o visual.
import { WEARABLES, PLUSHIES, drawItem } from './wardrobe-art.js?v=150';
import { wardrobe, wear } from './wardrobe-store.js?v=150';
import { climateById, climateAsset } from './climates.js?v=150';

export const species={ bunny:'Coelhinho',penguin:'Pinguim',cat:'Gatinho',fox:'Raposinha',bat:'Morceguinho' };
export const slots={head:'Cabeça',face:'Óculos',outfit:'Roupas',neck:'Pescoço',ears:'Brincos',extra:'Extras'};
export const rarity=['','Comum','Raro','Épico','Lendário','Mítico'];
const allItems=[...WEARABLES,...PLUSHIES];
const byId=new Map(allItems.map(i=>[i.id,i]));

export function validLook(look) {
  return !!look && typeof look==='object' && Object.getPrototypeOf(look)===Object.prototype && Object.keys(look).length<=6 &&
    Object.entries(look).every(([slot,id])=>Object.hasOwn(slots,slot) && byId.get(id)?.slot===slot);
}

export function add(parent,tag,cls='',text='',id='') {
  const node=document.createElement(tag);
  if(cls) node.className='wd-'+cls;
  if(id) node.id=id;
  if(tag==='button') node.type='button';
  if(text) node.textContent=text;
  parent.append(node);
  return node;
}

export function climate(root,theme) {
  const id=climateById(document.documentElement.dataset.diorama)?.id || (theme==='terror'?'terror':'natal-classico');
  if(root.dataset.climate===id)return;
  root.dataset.climate=id;
  root.style.setProperty('--wd-scene','url("'+climateAsset(id,'card')+'")');
}

// As chaves de cada opção são os IDs do perfil, nunca os nomes editáveis.
export function companions(profile,inventory,shelf=profile.get('shelf'),gacha=profile.get('gacha')) {
  const pet=profile.get('pet');
  const list=[];
  for(const [speciesId,name] of Object.entries(species)) {
    list.push({target:'pet:'+speciesId,name,group:'Mascotes',subject:{species:speciesId,action:'idle',frame:0,gear:'none'}});
  }
  for(const id of inventory.owned) {
    const item=byId.get(id);
    if(item?.slot==='plush')list.push({target:'plush:'+id,name:item.label,group:'Coleção',subject:{plush:id}});
  }
  for(const item of shelf.items)list.push({target:'memory:'+item.id,name:item.title,group:'Memórias',subject:{recipe:item.recipe}});
  for(const item of gacha?.myths??[])list.push({target:'myth:'+item.id,name:item.name,group:'Míticas',subject:{recipe:item.recipe}});
  return {list,active:'pet:'+pet.species};
}

export function chooseCompanion(select,choices,target,short=false) {
  const asValue=id=>short?id.replace(/^pet:/,''):id;
  const current=choices.list.find(c=>c.target===target) || choices.list.find(c=>c.target===choices.active);
  const signature=JSON.stringify(choices.list.map(c=>[c.target,c.name]));
  if(select._optionsKey!==signature){
    select._optionsKey=signature;
    select.replaceChildren();
    let group;
    for(const entry of choices.list){
      if(group?.label!==entry.group) {
        group=add(select,'optgroup');
        group.label=entry.group;
      }
      add(group,'option','',entry.name).value=asValue(entry.target);
    }
  }
  select.value=asValue(current.target);
  return current;
}

export function filters(parent,options,key,choose) {
  const bar=add(parent,'div','filters');
  bar.setAttribute('role','group');
  bar.setAttribute('aria-label','Categorias');
  const controls=Object.entries(options).map(([slot,label])=>{
    const btn=add(bar,'button','filter',label);
    btn.dataset[key]=slot;
    btn.onclick=()=>choose(slot);
    return btn;
  });
  return slot=>controls.forEach(btn=>btn.setAttribute('aria-pressed',String(slot===btn.dataset[key])));
}

export function itemGrid(parent,choose,shop=false) {
  const grid=add(parent,'div','grid');
  grid.setAttribute('role','group');
  grid.setAttribute('aria-label',shop?'Itens da vitrine':'Peças para provar');
  const cards=new Map();
  let last='';
  return (items,owned,look,selected)=>{
    const ids=items.map(i=>i.id).join(',');
    if(ids!==last) {
      last=ids;
      grid.classList.toggle('wd-dense',items.length>8);
      cards.clear();
      grid.replaceChildren();
      grid.scrollTop=0;
      for(const item of items) {
        const card=add(grid,'button','item');
        card.dataset.itemId=item.id;
        card.dataset.rarity=item.rarity;
        const art=add(card,'canvas','art');
        art.setAttribute('aria-hidden','true');
        if(item.slot==='tickets')art.replaceWith(add(card,'span','ticket','×'+item.quantity));
        else drawItem(art,item.id);
        add(card,'span','name',item.label);
        const status=add(card,'span','state');
        card.onclick=()=>choose(item);
        cards.set(item.id,{card,status});
      }
    }
    for(const item of items){
      const {card,status}=cards.get(item.id);
      const equip=look[item.slot]===item.id;
      const mine=owned.includes(item.id);
      card.dataset.status=equip?'on':mine?'own':shop?'sale':'lock';
      card.setAttribute('aria-pressed',String(item.id===selected));
      const text=equip?'Vestindo':mine?'Adquirido':shop?String(item.price):'Loja ou giro';
      status.textContent=text;
      card.title=[item.label,rarity[item.rarity],text+(shop&&!mine?' Kami Coins':'')].filter(Boolean).join(' · ');
      card.setAttribute('aria-label',card.title);
    }
  };
}

export function mountRack(ctx,root,preview) {
  const rack=add(root,'section','rack');
  const header=add(rack,'div','header');
  add(header,'h3','title','Minhas peças');
  const count=add(header,'span','count');
  let slot='head',target='',trial=null,current;
  const mark=filters(rack,slots,'wardrobeSlot',choice=>{
    slot=choice;
    trial=null;
    render();
  });
  const grid=itemGrid(rack,item=>{
    trial=item;
    render();
    if(root.clientWidth<700)root.querySelector('.pet-stage').scrollIntoView({block:'start'});
  });
  const footer=add(rack,'div','details');
  const desc=add(footer,'div','description');
  desc.setAttribute('aria-live','polite');
  const name=add(desc,'strong');
  const info=add(desc,'span');
  const clear=add(footer,'button','clear','Desfazer');
  clear.onclick=()=>{trial=null;render()};
  const action=add(footer,'button','cta','','wardrobe-action');
  action.onclick=()=>{
    if(!current) return ctx.openTab('shop',{target,filter:slot});
    const inventory=wardrobe(ctx.profile);
    if(!inventory.owned.includes(current.id)) return ctx.openTab('shop',{target,item:current.id});
    const id=inventory.looks[target]?.[slot]===current.id ? null : current.id;
    if(!wear(ctx.profile,target,slot,id))return ctx.notify('Não consegui salvar o visual. Tente de novo.');
    trial=null;
    render();
  };
  function render(inventory=wardrobe(ctx.profile)) {
    const {owned,looks}=inventory;
    const look=looks[target]??{};
    const items=WEARABLES.filter(i=>i.slot===slot);
    const equipped=look[slot];
    const worn=byId.get(equipped);
    const have=WEARABLES.filter(i=>owned.includes(i.id)).length;
    count.textContent=have+' / '+WEARABLES.length;
    mark(slot);
    current=trial || worn;
    const changing=!!trial && trial.id!==equipped;
    grid(items,owned,look,current?.id);
    clear.hidden=!changing;
    if(current){
      const mine=owned.includes(current.id);
      name.textContent=current.label;
      info.textContent=rarity[current.rarity]+' · '+(!changing?'Vestindo':mine?'Prévia':'Loja ou Gachapon');
      action.textContent=changing?(mine?'Vestir':'Ver na loja'):'Tirar';
    } else {
      name.textContent='Experimente uma peça';
      info.textContent='O visual é salvo por personagem.';
      action.textContent='Ir à loja';
    }
    preview(changing?{...look,[slot]:trial.id}:look,changing);
  }
  return {
    update(next,inventory,opts) {
      if(opts || next!==target) {
        trial=WEARABLES.find(i=>i.id===opts?.item)??null;
        slot=trial?.slot || slot;
        target=next;
      }
      render(inventory);
    }
  };
}
