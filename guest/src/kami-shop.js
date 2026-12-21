import { WEARABLES, PLUSHIES, drawLook } from './wardrobe-art.js?v=161';
import { wardrobe, buy, buyPack, wear, PACK_SIZE, PACK_COST, SPIN_COST } from './wardrobe-store.js?v=161';
import { createKamiPortrait } from './kami-portrait.js?v=161';
import { slots, rarity, add, filters, itemGrid, climate, companions, chooseCompanion } from './wardrobe-view.js?v=161';

const pack={id:'pack',slot:'tickets',label:PACK_SIZE+' giros',price:PACK_COST,quantity:PACK_SIZE};
const stock=[...WEARABLES,...PLUSHIES,pack];
const categories={daily:'Destaques',all:'Tudo',...slots,plush:'Pelúcias',tickets:'Pacotes'};

// Uma peça por tipo, mais duas pelúcias. Destaques só mudam a vitrine, nunca a disponibilidade.
export function dailyPicks(date=new Date()) {
  const day=Date.UTC(date.getFullYear(),date.getMonth(),date.getDate())/86400000;
  const pieces=Object.keys(slots).map((slot,i)=>{
    const pool=WEARABLES.filter(item=>item.slot===slot);
    return pool[(day+i)%pool.length];
  });
  const first=PLUSHIES[day%PLUSHIES.length];
  const second=PLUSHIES[(day+13)%PLUSHIES.length];
  return [pieces[0],first,...pieces.slice(1,5),second,pieces[5]];
}

export function mountShop(ctx) {
  const {profile}=ctx;
  const root=add(ctx.panel,'div','panel');
  root.classList.add('wd-shop');
  const showcase=add(root,'section','showcase');
  showcase.setAttribute('aria-label','Provador da loja');
  const counter=add(showcase,'div','counter');
  const kami=createKamiPortrait(64,'normal');
  counter.append(kami);
  const say=add(counter,'div','say');
  say.setAttribute('role','status');
  const label=add(showcase,'label','choice','Provar em');
  const select=add(label,'select','','','shop-target');
  const stage=add(showcase,'div','stage');
  const preview=add(stage,'canvas','preview','','shop-preview');
  const stamp=add(stage,'span','badge');
  const description=add(showcase,'div','product');
  const name=add(description,'strong');
  const price=add(description,'span','price');
  const actions=add(showcase,'div','actions');
  const buyButton=add(actions,'button','cta','','shop-buy');
  const cancel=add(actions,'button','clear','Cancelar','shop-cancel');
  const confirm=add(actions,'button','cta','Confirmar','shop-confirm');
  const rack=add(root,'section','rack');
  const header=add(rack,'div','header');
  const title=add(header,'h3','title');
  const count=add(header,'span','count');
  const mark=filters(rack,categories,'shopFilter',filter=>chooseFilter(filter));
  const grid=itemGrid(rack,item=>{
    current=item;
    reset();
    render();
    if(root.clientWidth<700)showcase.scrollIntoView({block:'nearest'});
  },true);
  let category='daily',target='',items=[],current,pending=null,purchased=false;
  let active=false;
  function reset() {
    pending=null;
    purchased=false;
  }
  function chooseFilter(filter,initial) {
    category=Object.hasOwn(categories,filter)?filter:'daily';
    items=category==='daily'?dailyPicks():category==='all'?stock:stock.filter(i=>i.slot===category);
    const balance=profile.get('wallet').balance;
    const owned=wardrobe(profile).owned;
    current=items.find(i=>i.id===initial) || items.find(i=>!owned.includes(i.id) && i.price<=balance) || items[0];
    reset();
    render();
  }
  function render() {
    if(!current)return;
    const inventory=wardrobe(profile);
    const {owned,looks,tickets}=inventory;
    const balance=profile.get('wallet').balance;
    const model=chooseCompanion(select,companions(profile,inventory),target);
    target=model.target;
    const look=looks[target] || {};
    const isPack=current===pack;
    const isPlush=current.slot==='plush';
    const mine=owned.includes(current.id);
    const worn=look[current.slot]===current.id;
    const missing=current.price-balance;
    const theme=ctx.getTheme();
    climate(root,theme);
    mark(category);
    title.textContent=category==='daily'?'Destaques do dia':category==='all'?'Catálogo completo':categories[category];
    count.textContent=items.length===1?'1 item':items.length+' itens';
    grid(items,owned,look,current.id);
    label.hidden=isPack||isPlush;
    preview.hidden=isPack;
    stage.classList.toggle('wd-pet-model',!!model.subject.species && !isPack && !isPlush);
    stage.classList.toggle('wd-pack',isPack);
    if(isPack) stage.dataset.quantity='×'+PACK_SIZE;
    if(isPlush)drawLook(preview,{plush:current.id},looks['plush:'+current.id] || {});
    else if(!isPack) {
      const old=profile.get('pet').accessory;
      const gear=ctx.petItems?.().some(i=>!i.consumable && i.accessory===old) ? old : 'none';
      drawLook(preview,{...model.subject,theme:theme==='terror'?'terror':'natal',gear},{...look,[current.slot]:current.id});
    }
    preview.setAttribute('aria-label',isPlush?current.label:model.name+' com '+current.label);
    stamp.textContent=isPack?'Você tem '+tickets+' giros':rarity[current.rarity];
    stamp.dataset.rarity=current.rarity??1;
    name.textContent=current.label;
    price.textContent=mine?(worn?'Vestindo':'Adquirido'):current.price+' Kami Coins';
    price.classList.toggle('wd-price',!mine);
    const canPay=!mine && missing<=0;
    if(!canPay || pending!==current) pending=null;
    buyButton.hidden=!!pending;
    cancel.hidden=confirm.hidden=!pending;
    buyButton.disabled=!mine && missing>0 && !purchased;
    buyButton.textContent=mine?(isPlush?'Vestir pelúcia':worn?'Ver no guarda-roupa':'Vestir agora!'):
      purchased?'Ir à Gachapon':missing>0?'Faltam '+missing+' Kami Coins':'Comprar';
    kami.dataset.expression=pending?'pensando':purchased?'feliz':'normal';
    say.textContent=pending?'Comprar por '+current.price+'? Sobram '+(balance-current.price)+' Kami Coins.':
      purchased?(isPack?'Os giros já estão na máquina!':isPlush?'Já está na sua estante!':'Chegou ao seu guarda-roupa!'):
      isPack?'Economize '+(SPIN_COST*PACK_SIZE-PACK_COST)+' Kami Coins no pacote.':
      mine?'Essa peça já é sua!':isPlush?'Mais uma companhia para o seu Palco?':'Prove à vontade! Só cobro se confirmar.';
    if(pending)confirm.setAttribute('aria-label','Confirmar compra de '+current.label+' por '+current.price+' Kami Coins');
  }
  select.onchange=()=>{
    reset();
    target=select.value;
    render();
  };
  cancel.onclick=()=>{
    reset();
    render();
    buyButton.focus();
  };
  buyButton.onclick=()=>{
    if(!current || pending)return;
    if(current===pack && purchased)return ctx.openTab('gacha');
    const inventory=wardrobe(profile);
    if(inventory.owned.includes(current.id)){
      if(current.slot==='plush')return ctx.openTab('pet',{target:'plush:'+current.id});
      if(inventory.looks[target]?.[current.slot]!==current.id && !wear(profile,target,current.slot,current.id))
        return ctx.notify('Não consegui salvar o visual. Tente de novo.');
      return ctx.openTab('pet',{target,item:current.id});
    }
    pending=current;
    render();
    if(pending)cancel.focus({preventScroll:true});
  };
  confirm.onclick=()=>{
    if(!pending || pending!==current)return;
    pending=null;
    purchased=current===pack ? buyPack(profile) : buy(profile,current.id);
    if(!purchased)ctx.notify('Compra não concluída. Confira o saldo e tente de novo.');
    render();
    buyButton.focus({preventScroll:true});
  };
  const unsubscribe=profile.subscribe(section=>{
    if(active && !ctx.panel.hidden && ['wallet','wardrobe','gacha','pet','shelf'].includes(section)) render();
  });
  return {
    open(opts={}) {
      active=true;
      target=opts.target || '';
      const item=stock.find(i=>i.id===opts.item);
      chooseFilter(item?.slot || opts.filter,item?.id);
      const greeting=ctx.living?.shopLine();
      if(!opts.item && !opts.filter && greeting)say.textContent=greeting;
    },
    destroy(){active=false;unsubscribe?.();root.remove()}
  };
}
