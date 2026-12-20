// Illustrative catalogue specifications, in grams. Replace with the actual product records.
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
   for(const key of components)units.push(productModels[key]?.weightGrams);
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
function refreshDelivery(){
 const quote=quoteDelivery(cartItems),pickup=$('pickup').checked;
 if(!cartItems.length)basketCode.reset();else basketCode.validate();
 const subtotal=discountTotals(cartItems,'',basketCode.current).total;
 $('deliveryCost').textContent=quote?format(quote.fee):'À confirmer';
 $('grandTotal').textContent=pickup?format(subtotal):quote?format(subtotal+quote.fee):'À confirmer';
 $('orderButton').disabled=!pickup&&!quote;
}
$('shippingOptions').addEventListener('change',refreshDelivery);
const cablePrice=5;
function lineTotal(x){return x.unit*x.quantity+(x.accessory?cablePrice:0)}
function cartSubtotal(){return cartItems.reduce((n,x)=>n+lineTotal(x),0)}
const help=$('feeHelp'),wrap=$('helpWrap');
let pinned=false;
function showFees(open){
 $('feeTip').hidden=!open;
 help.setAttribute('aria-expanded',String(open));
 if(!open)pinned=false;
}
wrap.addEventListener('pointerenter',e=>{if(e.pointerType==='mouse')showFees(true)});
wrap.addEventListener('pointerleave',()=>{if(!pinned&&document.activeElement!==help)showFees(false)});
help.addEventListener('focus',()=>{if(help.matches(':focus-visible'))showFees(true)});
help.addEventListener('click',()=>{pinned=!pinned;showFees(pinned)});
help.addEventListener('blur',()=>showFees(false));
document.addEventListener('click',e=>{if(!wrap.contains(e.target))showFees(false)});
document.addEventListener('keydown',e=>{if(e.key==='Escape')showFees(false)});
