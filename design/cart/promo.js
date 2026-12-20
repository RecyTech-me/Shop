// Amounts are in centimes and percentages in hundredths of a percent.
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
function discountTotals(lines,method,promo,fee=0,rate=10){
 const subtotal=lines.reduce((sum,x)=>sum+Math.round(lineTotal(x)*100),0);
 const net=subtotal-(promo?.cents||0);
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
const basketCode=promoControl('cart',()=>cartItems,refreshDelivery);
