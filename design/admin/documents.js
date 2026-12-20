function refreshDocuments(){
 const blocked=order.cancelled||order.expired||order.payment==='failed';
 $('orderDocs').hidden=!!blocked;
 $('addressDoc').hidden=!!(order.pickup||!order.street||!order.postal||!order.town);
 if(blocked&&$('docDialog').open)$('docDialog').close();
}
function selectPaper(label){
 $('paper').hidden=label;
 $('addressPaper').hidden=!label;
 $('docDialog').setAttribute('aria-labelledby',label?'addressHeading':'docHeading');
}
$('addressDoc').onclick=()=>{
 if($('orderDocs').hidden||$('addressDoc').hidden)return;
 selectPaper(true);
 $('addressPaper').querySelector('img').src=brand.querySelector('img').src;
 $('addressName').textContent=[order.firstName,order.lastName].filter(Boolean).join(' ');
 $('addressStreet').textContent=order.street;
 $('addressCity').textContent=order.postal+' '+order.town;
 $('addressRef').textContent='Commande '+order.ref;
 $('docDialog').showModal();$('docDialog').scrollTop=0;
};
function renderPaper(invoice){
 const o=order;
 if($('orderDocs').hidden)return;
 selectPaper(false);
 $('paper').querySelector('img').src=brand.querySelector('img').src;
 $('docHeading').textContent=invoice?'Facture':'Bon de livraison';
 $('docRef').textContent='Commande '+o.ref;
 $('docRecipient').textContent=invoice?'Facturation':o.pickup?'Retrait':'Livraison';
 const locationLines=invoice&&o.billStreet?[o.billStreet,o.billPostal+' '+o.billTown]:o.pickup?[]:[o.street,o.postal+' '+o.town];
 $('docAddress').textContent=[[o.firstName,o.lastName].filter(Boolean).join(' '),...locationLines].join('\n');
 const method=o.method==='cash'&&o.immediate?'Espèces':checkoutMethods[o.method];
 $('docMode').textContent=invoice?method+' · '+(o.payment==='paid'?'Payé':'En attente'):o.immediate?'Remise sur place':o.pickup?'Retrait sur rendez-vous':'Expédition';
 $('docDate').textContent='Commande du '+o.dates[0].split('-').reverse().join('.');
 $('docPrice').hidden=!invoice;
 const lines=$('docLines'),totals=$('docTotals');
 lines.replaceChildren();totals.replaceChildren();totals.hidden=!invoice;
 function addLine(name,detail,qty,amount){
  const row=lines.insertRow(),item=row.insertCell();
  item.append(makeText('b',name));
  if(detail)item.append(makeText('small',detail));
  row.insertCell().textContent=qty;
  if(invoice)row.insertCell().textContent=format(amount);
 }
 for(const x of o.lines){
  const config=x.configuration==='Configuration standard'?'':x.configuration;
  addLine(x.name,config,x.quantity,x.unit*x.quantity);
  if(x.accessory)addLine('Câble vidéo',x.name,1,cablePrice);
 }
 if(invoice){
  function sum(label,value){
   const row=document.createElement('div');
   row.append(makeText('span',label),makeText('b',value));totals.append(row);
  }
  const {subtotal,saving,total}=orderAmounts(o.method,o);
  sum('Sous-total',format(subtotal));
  if(o.promo)sum('Code '+o.promo.code,'−'+format(o.promo.cents/100));
  if(saving)sum('Remise de 10 %','−'+format(saving));
  if(!o.pickup)sum('Livraison',format(o.fee));
  sum('Total',format(total));
 }
}
function openDocument(invoice){
 if($('orderDocs').hidden)return;
 renderPaper(invoice);
 $('docDialog').showModal();$('docDialog').scrollTop=0;
}
$('invoiceDoc').onclick=()=>openDocument(true);
$('deliveryDoc').onclick=()=>openDocument(false);
$('closeDoc').onclick=()=>$('docDialog').close();
$('printDoc').onclick=()=>window.print();
// Print in normal flow so long orders can span multiple sheets.
window.addEventListener('beforeprint',()=>{
 if(!$('docDialog').open||$('printPaper'))return;
 const sheet=($('addressPaper').hidden?$('paper'):$('addressPaper')).cloneNode(true);
 sheet.id='printPaper';
 for(const el of sheet.querySelectorAll('[id]')){el.classList.add(el.id);el.removeAttribute('id')}
 document.body.append(sheet);
});
window.addEventListener('afterprint',()=>$('printPaper')?.remove());
