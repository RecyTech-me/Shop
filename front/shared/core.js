const categories=[['Tous les produits','grid'],['Ordinateurs portables','laptop'],['Ordinateurs fixes','tower'],['Écrans','screen'],['Périphériques','mouse'],['Vidéoprojecteurs','projector'],['Packs','grid']];
const imageAssets={"epson585w":"assets/epson585w.webp","hp240c":"assets/hp240c.webp","keyboard":"assets/keyboard.webp","keyboard2":"assets/keyboard2.webp","mouse":"assets/mouse.webp","noel":"assets/noel.webp","optiplex7050":"assets/optiplex7050.webp","optiplex7060":"assets/optiplex7060.webp","p2016":"assets/p2016.webp","p2412h":"assets/p2412h.webp","p2417h":"assets/p2417h.webp","product-example":"assets/product-example.webp"};
const products=[
['Pack de Noël','Pack complet',6,80,2,false,'noel',false,true],
['Dell Latitude E5550','Ordinateur portable',1,20,7,true,'product-example',false],
['Dell OptiPlex 7060','Ordinateur fixe',2,50,13,true,'optiplex7060',true],
['Dell P2417H','Écran',3,45,2,true,'p2417h',true],
['Clavier Dell KB522','Périphérique',4,10,17,true,'keyboard',true],
['Dell OptiPlex 7050','Ordinateur fixe',2,40,6,true,'optiplex7050',true],
['HP EliteDisplay E240c','Écran',3,35,1,true,'hp240c',true],
['Dell P2016','Écran',3,35,1,true,'p2016',true],
['Souris classique','Périphérique',4,7.5,22,false,'mouse',true],
['Dell P2412H','Écran',3,25,1,true,'p2412h',true],
['Epson 585W','Vidéoprojecteur',5,115,2,true,'epson585w',true],
['Clavier Dell Y-U0003-DEL','Périphérique',4,10,1,false,'keyboard2',true]
];

const $=id=>document.getElementById(id);
const format=price=>price.toFixed(2)+' CHF';
const packPhoto=()=>'<div class="packshot" data-photo="noel"><span class="pack-badge">OFFRE DE NOËL</span><img src="'+imageAssets.noel+'" alt="Ordinateur, écran, clavier et souris"></div>';
// Framing boxes measured on the original demo assets. Keep the source pixels intact.
const frames={
 epson585w:[23,35,200,174],hp240c:[28,30,189,151],keyboard:[42,47,166,81],
 keyboard2:[13,33,219,144],mouse:[35,50,178,118],optiplex7050:[60,9,127,205],
 optiplex7060:[14,8,220,206],p2016:[12,9,223,205],p2412h:[13,18,221,162],
 p2417h:[11,9,222,197],'product-example':[28,95,745,412]
};
const originalPhotos={
 "hp240c": "https://shop.recytech.me/static/uploads/products/1793379009368-ecb3cd8b3d2e8ceb-display.webp",
 "optiplex7050": "https://shop.recytech.me/static/uploads/products/1777726303914-9f3259565c566c3c.png",
 "optiplex7060": "https://shop.recytech.me/static/uploads/products/1777666634406-8802656463c5da5c.png",
 "mouse": "https://shop.recytech.me/static/uploads/products/1777725480247-e478553eda029a07.png",
 "keyboard": "https://shop.recytech.me/static/uploads/products/1777724968213-46ecaa448f551d6b.png",
 "keyboard2": "https://shop.recytech.me/static/uploads/products/1777725218367-bafba4501ac327fb.png",
 "product-example": "https://shop.recytech.me/static/uploads/products/1777724935866-c65eae7ae8ddc523.png",
 "epson585w": "https://shop.recytech.me/static/uploads/products/1775931416878-9a702a5269248140.png",
 "p2417h": "https://shop.recytech.me/static/uploads/products/1775929835480-c7025f07ee9caeb5.png",
 "p2412h": "https://shop.recytech.me/static/uploads/products/1775929972977-e83a0e4e899b9f91.png",
 "p2016": "https://shop.recytech.me/static/uploads/products/1775928939917-b5e108935ed34fb4.png"
};
function loadOriginal(key,priority){
  if(key==='optiplex7060')return decodePhoto(key,priority,'https://shop.recytech.me/static/uploads/products/1777666634411-9cf434c190572ca2.png').catch(()=>decodePhoto(key,priority,originalPhotos[key]));
  return decodePhoto(key,priority,originalPhotos[key]);
 }
 function decodePhoto(key,priority,url){
 const image=new Image();
 image.decoding='async';image.referrerPolicy='no-referrer';image.fetchPriority=priority;
 image.src=url;
 return image.decode().then(()=>{
  const [,,width,height]=frames[key];
  if(image.naturalWidth*image.naturalHeight<=width*height)throw Error('Keep embedded photo');
  image.style.setProperty('--native-w',image.naturalWidth+'px');
  image.style.setProperty('--native-h',image.naturalHeight+'px');
  return image;
 });
}
function improvePhoto(frame,priority){
 if(!frame.isConnected||frame.dataset.loading||!Image.prototype.decode)return;
 frame.dataset.loading='true';
 const key=frame.dataset.photo;
 if(key==='noel'){
  const keys=['p2417h','optiplex7060','keyboard','mouse'];
  Promise.all(keys.map(k=>loadOriginal(k,priority))).then(images=>{
   if(!frame.isConnected)return;
   const group=document.createElement('span');group.className='bundle-images';
   group.setAttribute('role','img');group.setAttribute('aria-label','Ordinateur, écran, clavier et souris');
   images.forEach((img,i)=>{img.alt='';img.className=['screen','tower','keyboard','mouse'][i];group.append(img)});
   frame.querySelector('img').replaceWith(group);
  }).catch(()=>{delete frame.dataset.loading});
  return;
 }
 loadOriginal(key,priority).then(img=>{
  if(!frame.isConnected)return;
  img.alt=frame.getAttribute('aria-label')||'';img.className='original';
  frame.replaceWith(img);
 }).catch(()=>{delete frame.dataset.loading});
}
const photoObserver=typeof IntersectionObserver==='function'?new IntersectionObserver(entries=>{
 for(const entry of entries)if(entry.isIntersecting){photoObserver.unobserve(entry.target);improvePhoto(entry.target,'low')}
},{rootMargin:'200px'}):null;
function refreshPhotos(root,detail=false){
 for(const frame of root.querySelectorAll('[data-photo]')){
  if(!detail&&photoObserver)photoObserver.observe(frame);
  else improvePhoto(frame,detail?'high':'low');
 }
}

function photo(p,detail=false){
 if(p[8])return packPhoto();
 const [w,h]=p[7]?[246,214]:[800,600];
 const label=detail?'role="img" aria-label="'+p[0]+'"':'aria-hidden="true"';
 const [,,fw,fh]=frames[p[6]];
 return '<svg class="framed" data-photo="'+p[6]+'" style="--native-w:'+fw+'px;--native-h:'+fh+'px" '+label+' viewBox="'+frames[p[6]].join(' ')+'" preserveAspectRatio="xMidYMid meet"><image width="'+w+'" height="'+h+'" class="'+(p[7]?'audit-photo':'')+'" href="'+imageAssets[p[6]]+'"/></svg>';
}
const normalizeText=value=>value.normalize('NFD').replace(/\p{M}/gu,'').toLocaleLowerCase('fr').trim();
const svg=id=>'<svg aria-hidden="true"><use href="#'+id+'"/></svg>';
const productModels={
 optiplex7060:{extraPhotos:[originalPhotos.optiplex7060],description:'Un ordinateur fixe compact pour la bureautique, les études et le quotidien.',variants:[{id:'8',name:'8 Go de RAM',price:50,stock:8},{id:'16',name:'16 Go de RAM',price:65,stock:5}],specs:[['Format','Ordinateur fixe'],['Mémoire vive',''],['Câble d’alimentation','Inclus']],accessory:true},
 noel:{description:'Un poste complet avec ordinateur, écran, clavier et souris.',specs:[['Contenu','Ordinateur, écran, clavier et souris'],['Câble d’alimentation','Inclus']]},
 p2417h:{description:'Écran Dell pour le travail et le quotidien.',specs:[['Type','Écran'],['Câble d’alimentation','Inclus']],accessory:true},
};
function getModel(p){return productModels[p[6]]||{description:p[1]+' reconditionné.',specs:[['Type',p[1]]],accessory:p[2]===3||p[2]===2}}
function getVariants(p){return getModel(p).variants||[{id:'base',name:'Configuration standard',price:p[3],stock:p[4]}]}
// The demo bundle draws on the same component counts as individual products.
const bundleParts=[['optiplex7060','8'],['p2417h','base'],['keyboard','base'],['mouse','base']];
const demoWeights={optiplex7060:5300,optiplex7050:5200,'product-example':2300,p2417h:5550,p2412h:5700,p2016:4300,hp240c:6100,epson585w:5500,keyboard:650,keyboard2:620,mouse:100};
const shippingRules={packaging:1000,limit:30000,lightLimit:10000,lightFee:12,heavyFee:21,cable:150};
const weightLabel=g=>(g/1000).toLocaleString('fr-CH',{maximumFractionDigits:3})+' kg';
for(const product of products){
 const key=product[6];
 const model=getModel(product);
 model.accessory=product[2]===3||product[2]===5;
 if(key!=='noel')model.weightGrams=demoWeights[key];
 productModels[key]=model;
}
function productWeight(p){
 if(p[6]!=='noel')return getModel(p).weightGrams;
 return bundleParts.reduce((n,[key])=>n+productModels[key].weightGrams,0);
}
function quoteDelivery(lines,rules=shippingRules){
 const units=[];
 for(const line of lines){
  const components=line.product==='noel'?bundleParts.map(([key])=>key):[line.product];
  for(let i=0;i<line.quantity;i++){
   if(line.weights)units.push(...line.weights);else for(const key of components)units.push(productModels[key]?.weightGrams);
  }
  if(line.accessory)units.push(rules.cable);
 }
 if(units.some(g=>!Number.isSafeInteger(g)||g<=0||g+rules.packaging>rules.limit))return null;
 const parcels=[];
 for(const grams of units.sort((a,b)=>b-a)){
  const index=parcels.findIndex(weight=>weight+grams<=rules.limit);
  if(index<0)parcels.push(rules.packaging+grams);
  else parcels[index]+=grams;
 }
 return {parcels,fee:parcels.reduce((n,g)=>n+(g<=rules.lightLimit?rules.lightFee:rules.heavyFee),0)};
}
const cablePrice=5;
function lineTotal(x){return x.unit*x.quantity+(x.accessory?cablePrice:0)}
const campaigns=[
 {code:'RECY10',kind:'percent',amount:1000,enabled:true,scope:'all',include:[],exclude:[],minimum:0,uses:0},
 {code:'ECRAN5',kind:'fixed',amount:500,enabled:true,scope:'categories',include:['3'],exclude:['p2016'],minimum:0,uses:0,limit:20}
];
const promoToday=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Zurich'}).format(new Date());
const cleanCode=value=>value.trim().toUpperCase();
function campaignState(c,date=promoToday()){
 if(!c.enabled)return 'Désactivé';
 if(c.start&&c.start>date)return 'Planifié';
 if(c.end&&c.end<date)return 'Expiré';
 if(c.limit&&c.uses>=c.limit)return 'Épuisé';
 return 'Actif';
}
function promoEligible(c,p){
 return p&&!c.exclude.includes(p[6])&&(c.scope==='all'||c.scope==='except'||c.include.includes(c.scope==='categories'?String(p[2]):p[6]));
}
function offer(code,lines,lookup=itemProduct){
 const c=campaigns.find(x=>x.code===cleanCode(code));
 if(!c)return {error:'Code inconnu.'};
 const state=campaignState(c);
 if(state!=='Actif')return {error:state==='Planifié'?'Ce code n’est pas encore actif.':'Code '+state.toLowerCase()+'.'};
 const eligible=lines.reduce((sum,x)=>sum+(promoEligible(c,lookup(x))?Math.round(lineTotal(x)*100):0),0);
 if(!eligible)return {error:'Ce code ne s’applique à aucun de ces articles.'};
 if(eligible<c.minimum)return {error:'Minimum de '+format(c.minimum/100)+' sur les articles éligibles.'};
 const cents=c.kind==='fixed'?Math.min(eligible,c.amount):Math.round(eligible*c.amount/10000);
 return cents?{code:c.code,cents}:{error:'Montant éligible insuffisant.'};
}
function discountTotals(lines,method,promo,fee=0,rate=10,manualCents=0){
 const subtotal=lines.reduce((sum,x)=>sum+Math.round(lineTotal(x)*100),0);
 const net=Math.max(0,subtotal-(promo?.cents||0)-manualCents);
 const saving=['cash','bitcoin'].includes(method)?Math.round(net*Math.round(rate*100)/10000):0;
 return {subtotal:subtotal/100,saving:saving/100,total:(net-saving+Math.round(fee*100))/100};
}
function usePromo(promo){
 if(promo)campaigns.find(c=>c.code===promo.code).uses++;
}
function showPromo(prefix,promo){
 $(prefix+'PromoRow').hidden=!promo;
 $(prefix+'PromoLabel').textContent=promo?'Code '+promo.code:'';
 $(prefix+'PromoAmount').textContent=promo?'−'+format(promo.cents/100):'';
}
function promoControl(prefix,getLines,refresh,lookup){
 let applied=null;
 const input=$(prefix+'Code'),toggle=$(prefix+'Toggle'),panel=$(prefix+'Panel'),status=$(prefix+'Message');
 function display(){
  showPromo(prefix,applied);
  toggle.hidden=!!applied||!panel.hidden;
  $(prefix+'Remove').hidden=!applied;
 }
 function reset(message=''){
  applied=null;input.value='';status.textContent=message;panel.hidden=true;display();
 }
 function validate(){
  if(!applied)return true;
  const next=offer(applied.code,getLines(),lookup);
  if(next.error){reset('Code retiré. '+next.error);return false}
  applied=next;display();return true;
 }
 function apply(){
  const result=offer(input.value,getLines(),lookup);
  if(result.error){status.textContent=result.error;input.focus();return}
  applied=result;status.textContent='';panel.hidden=true;display();refresh();
  $(prefix+'Remove').focus({preventScroll:true});
 }
 toggle.onclick=()=>{panel.hidden=false;display();input.focus()};
 $(prefix+'Apply').onclick=apply;
 $(prefix+'Remove').onclick=()=>{reset();refresh();toggle.focus({preventScroll:true})};
 input.onkeydown=e=>{
  if(e.key==='Enter'){e.preventDefault();apply()}
  if(e.key==='Escape'){e.preventDefault();reset();toggle.focus()}
 };
 return {get current(){return applied},validate,reset};
}
let visiblePage=null;
function transitionTo(page){
 if(visiblePage===page)return;
 if(visiblePage){
  visiblePage.classList.toggle('page-enter',false);
  page.classList.toggle('page-enter',true);
 }
 visiblePage=page;
}
let savedTimer;
function notifySaved(message){
 clearTimeout(savedTimer);
 $('savedNotice').textContent=message;
 savedTimer=setTimeout(()=>$('savedNotice').textContent='',2400);
}
window.addEventListener('hashchange',()=>{$('savedNotice').textContent=''});
const checkoutMethods={
 card:'Carte bancaire',
 bitcoin:'Bitcoin',
 transfer:'Virement bancaire',
 cash:'Espèces au retrait'
};
const itemProduct=x=>products.find(p=>p[6]===x.product);
const itemVariant=x=>getVariants(itemProduct(x)).find(v=>v.id===x.variant);
function makeLine(p,v,cable,n){
 return {product:p[6],name:p[0],variant:v.id,configuration:v.name,accessory:!!cable&&getModel(p).accessory,quantity:n,unit:v.price};
}
function orderAmounts(method,record=order){
 return discountTotals(record.lines,method,record.promo,record.fee,record.rate,record.manualCents);
}
if(window.ResizeObserver){
 for(const rail of document.querySelectorAll('#categoryNav,#stockOptions,#stockSummary,#orderFilters,#stockFilters,#catalogFilters')){
  function edges(){
   const end=rail.scrollWidth-rail.clientWidth;
   rail.classList.toggle('rail-more',end>2);
   rail.style.setProperty('--left-edge',rail.scrollLeft>2?'32px':'0px');
   rail.style.setProperty('--right-edge',rail.scrollLeft<end-2?'32px':'0px');
  }
  rail.addEventListener('scroll',edges,{passive:true});
  new ResizeObserver(edges).observe(rail);
  new MutationObserver(edges).observe(rail,{childList:true,subtree:true});
 }
}
document.querySelector('.jump').onclick=e=>{
 e.preventDefault();
 const main=document.querySelector('main:not([hidden])');
 if(main){main.tabIndex=-1;main.focus()}
};
function setPageTitle(){
 const main=document.querySelector('main:not([hidden])');
 const title=main&&[...main.querySelectorAll('h1')].find(h=>!h.closest('[hidden]'));
 document.title=(title?.textContent.trim()||'Boutique')+' · RecyTech';
}


function shipmentSummary(o){
 const parcels=o.parcels?.length?o.parcels:[o];
 return parcels.map((parcel,i)=>{
  const text=[parcel.carrier,parcel.parcelRef].filter(Boolean).join(' · ');
  if(parcels.length===1)return text;
  return 'Colis '+(i+1)+' · '+(text||'Suivi à venir');
 }).join('\n');
}
